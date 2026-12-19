import { useMemo, useState } from 'react'
import AnalysisFlow from '../components/AnalysisFlow'
import Countdown from '../components/Countdown'
import ResultsDashboard from '../components/ResultsDashboard'
import { ScoreDial } from '../components/charts'
import { Button, Card, Icon, PageHeader, ScoreBadge } from '../components/ui'
import { attemptFromResult } from '../lib/attempts'
import type { AnalysisSuccess } from '../lib/pipeline'
import { scoreColor } from '../lib/render'
import { store } from '../lib/storage/localStore'
import type { Attempt, MultiplayerGame as Game } from '../lib/storage/types'
import { GROUP_ROUNDS, STAGE_LABEL, tournamentView, type FinalState, type Match, type TournamentView, type Turn } from '../lib/tournament'

type Stage = 'handoff' | 'countdown' | 'draw' | 'result'

interface Props {
  game: Game
  attempts: Attempt[]
  onFinished: () => void
  onRematch: () => void
  onChangePlayers: () => void
  onNewGame: () => void
}

const fmt = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(1))

function useView(game: Game, attempts: Attempt[]) {
  return useMemo(() => {
    const byId = new Map(attempts.map((a) => [a.id, a.score]))
    return tournamentView(game.tournament!, (id) => byId.get(id))
  }, [game, attempts])
}

/** Short headline for whose turn it is, e.g. "Semifinal 1 · #1 Alice vs #4 Dan". */
function turnHeading(game: Game, v: TournamentView, t: Turn) {
  const name = (i: number) => game.players[i].name
  if (t.stage === 'group') return `${STAGE_LABEL.group} · Round ${t.round! + 1} of ${GROUP_ROUNDS} · Turn ${t.position! + 1} of ${game.players.length}`
  if (t.stage === 'final') return `${STAGE_LABEL.final} · ${name(v.final!.order[0])} vs ${name(v.final!.order[1])}`
  const m = v.semis![t.stage === 'semi1' ? 0 : 1]
  return `${STAGE_LABEL[t.stage]} · #${m.seeds[0]} ${name(m.players[0])} vs #${m.seeds[1]} ${name(m.players[1])}`
}

/** What the player about to draw needs to know. */
function turnBrief(game: Game, v: TournamentView, t: Turn) {
  const name = (i: number) => game.players[i].name
  if (t.stage === 'group')
    return t.round === 0
      ? 'Draw one circle. Everyone draws twice and your best circle counts. The top 4 go to the semifinals.'
      : 'Second circle of the group stage. Only your best circle counts.'
  if (t.stage === 'semi1' || t.stage === 'semi2')
    return t.toBeat !== undefined ? `${name(t.opponent!)} drew ${fmt(t.toBeat)}. Beat it to reach the final.` : `One circle each. The better circle goes to the final.`
  const f = v.final!
  if (f.draws.length === 0) return `The draw decided that ${name(t.player)} starts the final. One circle each to begin.`
  if (f.draws.length === 1) return `${name(t.opponent!)} drew ${fmt(t.toBeat)}. Now it’s your circle.`
  return `${name(t.opponent!)} leads with ${fmt(t.toBeat)}. Beat it to take the lead, otherwise ${name(t.opponent!)} wins the final.`
}

/** What just happened, shown after a draw. */
function outcomeText(game: Game, before: TournamentView, after: TournamentView, player: number) {
  const name = (i: number) => game.players[i].name
  if (after.phase === 'done') return { title: `${name(after.champion!)} is the champion!`, body: `${name(after.runnerUp!)} couldn’t beat ${fmt(after.final!.target)}.` }
  if (before.phase === 'group' && after.phase !== 'group') {
    const top = after.group.slice(0, 4).map((r) => name(r.player))
    return { title: 'Group stage complete', body: `${top.join(', ')} go to the semifinals.` }
  }
  if (before.next?.stage === 'semi1' || before.next?.stage === 'semi2') {
    const m = after.semis![before.next.stage === 'semi1' ? 0 : 1]
    if (m.winner !== null) return { title: `${name(m.winner)} goes to the final!`, body: `${fmt(m.scores[0])} vs ${fmt(m.scores[1])}` }
  }
  if (before.next?.stage === 'final' && after.final) {
    const last = after.final.draws[after.final.draws.length - 1]
    const next = after.next!
    if (last.outcome === 'takes-lead') return { title: `${name(player)} takes the lead!`, body: `${name(next.player)} now has to beat ${fmt(next.toBeat)}.` }
    if (last.outcome === 'leads' || (last.outcome === 'opening' && after.final.draws.length === 2))
      return { title: `${name(after.final.leader!)} leads`, body: `${name(next.player)} gets another chance to beat ${fmt(next.toBeat)}.` }
  }
  return null
}

function GroupTable({ game, view, highlight }: { game: Game; view: TournamentView; highlight?: number }) {
  const done = view.phase !== 'group'
  return (
    <ul className="divide-y divide-line/70">
      {view.group.map((r) => (
        <li key={r.player} className={`flex items-center gap-3 py-2.5 ${r.player === highlight ? 'animate-fade-up' : ''} ${done && r.seed === null ? 'opacity-50' : ''}`}>
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${r.seed ? 'bg-ink text-white' : 'bg-paper text-ink-2'}`}>
            {r.rank}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">{game.players[r.player].name}</span>
          <span className="tabular flex gap-2 text-xs text-mute">
            {r.scores.map((x, i) => (
              <span key={i} className="w-9 text-right">
                {fmt(x)}
              </span>
            ))}
          </span>
          {r.best !== null ? <ScoreBadge score={r.best} /> : <span className="w-14 text-center text-sm text-mute">—</span>}
        </li>
      ))}
    </ul>
  )
}

function MatchCard({ game, match }: { game: Game; match: Match }) {
  return (
    <div className="rounded-2xl border border-line/70 p-3">
      <div className="mb-1 text-xs font-medium uppercase tracking-wider text-mute">{STAGE_LABEL[match.stage]}</div>
      {match.players.map((p, k) => (
        <div key={p} className={`flex items-center gap-2 py-1 ${match.winner !== null && match.winner !== p ? 'opacity-50' : ''}`}>
          <span className="w-6 text-xs text-mute">#{match.seeds[k]}</span>
          <span className={`min-w-0 flex-1 truncate ${match.winner === p ? 'font-semibold' : ''}`}>{game.players[p].name}</span>
          <span className="tabular text-sm" style={{ color: match.scores[k] !== null ? scoreColor(match.scores[k]!) : undefined }}>
            {fmt(match.scores[k])}
          </span>
        </div>
      ))}
    </div>
  )
}

export function FinalLog({ players, final: f }: { players: Game['players']; final: FinalState }) {
  const label = { opening: 'Opening circle', leads: 'Opening circle · leads', 'takes-lead': 'Beat it · takes the lead', fails: 'Didn’t beat it' }
  return (
    <div className="rounded-2xl border border-line/70 p-3">
      <div className="mb-1 text-xs font-medium uppercase tracking-wider text-mute">Final</div>
      {f.draws.length === 0 && <p className="py-1 text-sm text-mute">{players[f.order[0]].name} starts (random draw).</p>}
      <ol className="space-y-1">
        {f.draws.map((d, k) => (
          <li key={k} className="flex items-center gap-2 text-sm">
            <span className="w-5 text-xs text-mute">{k + 1}.</span>
            <span className="min-w-0 flex-1 truncate">
              <b className="font-medium">{players[d.player].name}</b> <span className="text-mute">· {label[d.outcome]}</span>
            </span>
            <span className="tabular" style={{ color: scoreColor(d.score) }}>
              {fmt(d.score)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Board({ game, view, highlight }: { game: Game; view: TournamentView; highlight?: number }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_minmax(0,22rem)]">
      <Card className="p-5 sm:p-6">
        <h3 className="mb-1 font-display text-lg font-semibold">Group stage</h3>
        <p className="mb-2 text-xs text-mute">Best of {GROUP_ROUNDS} circles counts. Top 4 go to the semifinals.</p>
        <GroupTable game={game} view={view} highlight={highlight} />
      </Card>
      <Card className="space-y-3 p-5 sm:p-6">
        <h3 className="font-display text-lg font-semibold">Knockout</h3>
        {view.semis ? (
          <>
            <MatchCard game={game} match={view.semis[0]} />
            <MatchCard game={game} match={view.semis[1]} />
          </>
        ) : (
          <p className="text-sm text-mute">Semifinals: #1 vs #4 and #2 vs #3 after the group stage. One circle each.</p>
        )}
        {view.final ? (
          <FinalLog players={game.players} final={view.final} />
        ) : (
          <p className="text-sm text-mute">Final: 1 vs 1. The worse circle gets another chance until someone can’t beat the leading circle.</p>
        )}
      </Card>
    </div>
  )
}

export default function TournamentGame({ game, attempts, onFinished, onRematch, onChangePlayers, onNewGame }: Props) {
  const view = useView(game, attempts)
  const [stage, setStage] = useState<Stage>('handoff')
  const [details, setDetails] = useState(false)
  const [last, setLast] = useState<{ attempt: Attempt; result: AnalysisSuccess; before: TournamentView; player: number } | null>(null)

  const onResult = (r: AnalysisSuccess) => {
    const turn = view.next
    if (!turn) return
    const p = game.players[turn.player]
    const t = game.tournament!
    const attempt = attemptFromResult(r, { id: p.playerId, name: p.name }, { mode: 'multiplayer', gameId: game.id, round: t.draws.length })
    store.addAttempt(attempt)
    const tournament = { ...t, draws: [...t.draws, { stage: turn.stage, player: turn.player, attemptId: attempt.id }] }
    const scores = new Map([...attempts.map((a) => [a.id, a.score] as const), [attempt.id, attempt.score]])
    const done = tournamentView(tournament, (id) => scores.get(id)).phase === 'done'
    store.saveGame({ ...game, tournament, status: done ? 'finished' : 'playing' })
    if (done) onFinished()
    setLast({ attempt, result: r, before: view, player: turn.player })
    setDetails(false)
    setStage('result')
  }

  // ── Result of the circle just drawn
  if (stage === 'result' && last) {
    const outcome = outcomeText(game, last.before, view, last.player)
    return (
      <div className="space-y-6">
        <Card className="animate-fade-up p-6 sm:p-10">
          <div className="grid items-center gap-8 md:grid-cols-[auto_1fr]">
            <div className="mx-auto">
              <ScoreDial score={last.attempt.score} size={200} />
            </div>
            <div className="text-center md:text-left">
              <div className="text-sm font-medium uppercase tracking-widest text-mute">
                {last.attempt.playerName} · {last.before.next ? STAGE_LABEL[last.before.next.stage] : ''}
              </div>
              <h2 className="mt-1 font-display text-4xl font-semibold tracking-tight" style={{ color: scoreColor(last.attempt.score) }}>
                {last.attempt.rating}
              </h2>
              {outcome && (
                <div className="mt-4 rounded-2xl bg-paper px-4 py-3">
                  <div className="font-display text-xl font-semibold">{outcome.title}</div>
                  <div className="text-sm text-ink-2">{outcome.body}</div>
                </div>
              )}
              <div className="mt-6 flex flex-wrap justify-center gap-3 md:justify-start">
                {view.phase === 'done' ? (
                  <Button size="lg" onClick={() => setStage('handoff')}>
                    See final results <Icon name="trophy" />
                  </Button>
                ) : (
                  <Button size="lg" onClick={() => setStage('handoff')}>
                    Next: {game.players[view.next!.player].name} <Icon name="arrow" />
                  </Button>
                )}
                <Button variant="secondary" size="lg" onClick={() => setDetails((d) => !d)}>
                  {details ? 'Hide details' : 'Show details'}
                </Button>
              </div>
            </div>
          </div>
        </Card>
        {details && (
          <ResultsDashboard
            attempt={last.attempt}
            live={{ image: last.result.detection.image, measurements: last.result.measurements }}
            warnings={last.result.detection.warnings}
            animate={false}
          />
        )}
        <Board game={game} view={view} highlight={last.player} />
      </div>
    )
  }

  // ── Final results
  if (view.phase === 'done') {
    const name = (i: number) => game.players[i].name
    const semifinalLosers = view.semis!.map((m) => m.players.find((p) => p !== m.winner)!)
    return (
      <div>
        <PageHeader title="Tournament results" subtitle={`${game.players.length} players · group stage, semifinals and final`} />
        <Card className="mb-6 overflow-hidden px-4 py-10 text-center sm:px-10">
          <div className="text-sm font-medium uppercase tracking-widest text-mute">Champion</div>
          <div className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">{name(view.champion!)}</div>
          <div className="mt-2 text-ink-2">
            Winning circle{' '}
            <span className="tabular font-semibold" style={{ color: scoreColor(view.final!.target!) }}>
              {fmt(view.final!.target)}
            </span>
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-1 text-sm text-ink-2">
            <span>
              <b>2nd</b> {name(view.runnerUp!)}
            </span>
            <span>
              <b>Semifinals</b> {semifinalLosers.map(name).join(', ')}
            </span>
          </div>
        </Card>
        <div className="mb-6">
          <Board game={game} view={view} />
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Button size="lg" onClick={onRematch}>
            <Icon name="refresh" /> Rematch
          </Button>
          <Button size="lg" variant="secondary" onClick={onChangePlayers}>
            Change players
          </Button>
          <Button size="lg" variant="ghost" onClick={onNewGame}>
            New game
          </Button>
        </div>
      </div>
    )
  }

  // ── Whose turn
  const turn = view.next!
  const player = game.players[turn.player]
  return (
    <div>
      {stage === 'countdown' && <Countdown name={player.name} onDone={() => setStage('draw')} />}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-mute">{turnHeading(game, view, turn)}</div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (confirm('End this tournament? Scores already played are kept in the statistics.')) store.deleteGame(game.id)
          }}
        >
          End tournament
        </Button>
      </div>

      {stage === 'handoff' || stage === 'countdown' ? (
        <Card className="animate-fade-up px-6 py-14 text-center sm:py-20">
          <div className="text-sm font-medium uppercase tracking-[0.25em] text-mute">{STAGE_LABEL[turn.stage]} · Pass the device to</div>
          <div className="mt-3 font-display text-5xl font-semibold tracking-tight sm:text-6xl">{player.name}</div>
          <p className="mx-auto mt-4 max-w-md text-ink-2">{turnBrief(game, view, turn)}</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-mute">No time limit. Take your time.</p>
          <Button size="lg" className="mt-8" onClick={() => setStage('countdown')}>
            I’m ready <Icon name="play" />
          </Button>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="animate-fade-up p-5 sm:p-6">
            <div className="text-sm text-mute">Draw your circle. No time limit.</div>
            <div className="font-display text-2xl font-semibold">{player.name}</div>
            {turn.toBeat !== undefined && (
              <div className="mt-1 text-sm text-ink-2">
                Score to beat: <b className="tabular">{fmt(turn.toBeat)}</b>
              </div>
            )}
          </Card>
          <AnalysisFlow key={`${game.id}-${game.tournament!.draws.length}`} onResult={onResult} title={`${player.name}, photograph your circle`} />
        </div>
      )}

      <div className="mt-6">
        <Board game={game} view={view} />
      </div>
    </div>
  )
}
