import { useMemo, useState } from 'react'
import AnalysisFlow from '../components/AnalysisFlow'
import Countdown from '../components/Countdown'
import ResultsDashboard from '../components/ResultsDashboard'
import { ScoreDial } from '../components/charts'
import { Button, Card, Icon, PageHeader, ScoreBadge } from '../components/ui'
import { ratingLabel } from '../lib/analysis/scoreCalculator'
import { attemptFromResult } from '../lib/attempts'
import type { AnalysisSuccess } from '../lib/pipeline'
import { scoreColor } from '../lib/render'
import { store } from '../lib/storage/localStore'
import type { Attempt, MultiplayerGame as Game } from '../lib/storage/types'
import { advancing, GROUP_ROUNDS, hasSemis, STAGE_LABEL, tournamentView, type FinalState, type Match, type TournamentView, type Turn } from '../lib/tournament'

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

/** Short headline for whose turn it is, e.g. "Semifinal 1 · #1 Alice mot #4 Dan". */
function turnHeading(game: Game, v: TournamentView, t: Turn) {
  const name = (i: number) => game.players[i].name
  if (t.stage === 'group') return `${STAGE_LABEL.group} · Omgång ${t.round! + 1} av ${GROUP_ROUNDS} · Tur ${t.position! + 1} av ${game.players.length}`
  if (t.stage === 'final') return `${STAGE_LABEL.final} · ${name(v.final!.order[0])} mot ${name(v.final!.order[1])}`
  const m = v.semis![t.stage === 'semi1' ? 0 : 1]
  return `${STAGE_LABEL[t.stage]} · #${m.seeds[0]} ${name(m.players[0])} mot #${m.seeds[1]} ${name(m.players[1])}`
}

/** Who goes on from the group stage, e.g. "De 4 bästa går till semifinal." */
function advanceText(playerCount: number) {
  return hasSemis(playerCount) ? `De ${advancing(playerCount)} bästa går till semifinal.` : 'De 2 bästa går till final.'
}

/** What the player about to draw needs to know. */
function turnBrief(game: Game, v: TournamentView, t: Turn) {
  const name = (i: number) => game.players[i].name
  if (t.stage === 'group')
    return t.round === 0
      ? `Rita en cirkel. Alla ritar två gånger och din bästa cirkel räknas. ${advanceText(game.players.length)}`
      : 'Andra cirkeln i gruppspelet. Bara din bästa cirkel räknas.'
  if (t.stage === 'semi1' || t.stage === 'semi2')
    return t.toBeat !== undefined ? `${name(t.opponent!)} fick ${fmt(t.toBeat)}. Slå det för att gå till final.` : `En cirkel var. Den bättre cirkeln går till final.`
  const f = v.final!
  if (f.draws.length === 0) return `Lottningen avgjorde att ${name(t.player)} börjar finalen. En cirkel var till att börja med.`
  if (f.draws.length === 1) return `${name(t.opponent!)} fick ${fmt(t.toBeat)}. Nu är det din tur.`
  return `${name(t.opponent!)} leder med ${fmt(t.toBeat)}. Slå det för att ta ledningen, annars vinner ${name(t.opponent!)} finalen.`
}

/** What just happened, shown after a draw. */
function outcomeText(game: Game, before: TournamentView, after: TournamentView, player: number) {
  const name = (i: number) => game.players[i].name
  if (after.phase === 'done') return { title: `${name(after.champion!)} är mästare!`, body: `${name(after.runnerUp!)} kunde inte slå ${fmt(after.final!.target)}.` }
  if (before.phase === 'group' && after.phase !== 'group') {
    const n = game.players.length
    const top = after.group.slice(0, advancing(n)).map((r) => name(r.player))
    return { title: 'Gruppspelet är klart', body: `${top.join(hasSemis(n) ? ', ' : ' och ')} går till ${hasSemis(n) ? 'semifinal' : 'final'}.` }
  }
  if (before.next?.stage === 'semi1' || before.next?.stage === 'semi2') {
    const m = after.semis![before.next.stage === 'semi1' ? 0 : 1]
    if (m.winner !== null) return { title: `${name(m.winner)} går till final!`, body: `${fmt(m.scores[0])} mot ${fmt(m.scores[1])}` }
  }
  if (before.next?.stage === 'final' && after.final) {
    const last = after.final.draws[after.final.draws.length - 1]
    const next = after.next!
    if (last.outcome === 'takes-lead') return { title: `${name(player)} tar ledningen!`, body: `${name(next.player)} måste nu slå ${fmt(next.toBeat)}.` }
    if (last.outcome === 'leads' || (last.outcome === 'opening' && after.final.draws.length === 2))
      return { title: `${name(after.final.leader!)} leder`, body: `${name(next.player)} får en ny chans att slå ${fmt(next.toBeat)}.` }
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
  const label = { opening: 'Öppningscirkel', leads: 'Öppningscirkel · leder', 'takes-lead': 'Slog den · tar ledningen', fails: 'Slog den inte' }
  return (
    <div className="rounded-2xl border border-line/70 p-3">
      <div className="mb-1 text-xs font-medium uppercase tracking-wider text-mute">Final</div>
      {f.draws.length === 0 && <p className="py-1 text-sm text-mute">{players[f.order[0]].name} börjar (lottat).</p>}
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
        <h3 className="mb-1 font-display text-lg font-semibold">Gruppspel</h3>
        <p className="mb-2 text-xs text-mute">
          Bästa av {GROUP_ROUNDS} cirklar räknas. {advanceText(game.players.length)}
        </p>
        <GroupTable game={game} view={view} highlight={highlight} />
      </Card>
      <Card className="space-y-3 p-5 sm:p-6">
        <h3 className="font-display text-lg font-semibold">Slutspel</h3>
        {view.semis ? (
          <>
            <MatchCard game={game} match={view.semis[0]} />
            <MatchCard game={game} match={view.semis[1]} />
          </>
        ) : hasSemis(game.players.length) ? (
          <p className="text-sm text-mute">Semifinaler: #1 mot #4 och #2 mot #3 efter gruppspelet. En cirkel var.</p>
        ) : null}
        {view.final ? (
          <FinalLog players={game.players} final={view.final} />
        ) : (
          <p className="text-sm text-mute">Final: 1 mot 1. Den sämre cirkeln får en ny chans tills någon inte kan slå den ledande cirkeln.</p>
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
                {ratingLabel(last.attempt.rating)}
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
                    Se slutresultatet <Icon name="trophy" />
                  </Button>
                ) : (
                  <Button size="lg" onClick={() => setStage('handoff')}>
                    Nästa: {game.players[view.next!.player].name} <Icon name="arrow" />
                  </Button>
                )}
                <Button variant="secondary" size="lg" onClick={() => setDetails((d) => !d)}>
                  {details ? 'Dölj detaljer' : 'Visa detaljer'}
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
    const semifinalLosers = view.semis?.map((m) => m.players.find((p) => p !== m.winner)!) ?? []
    return (
      <div>
        <PageHeader title="Turneringsresultat" subtitle={`${game.players.length} spelare · gruppspel, ${view.semis ? 'semifinaler och ' : ''}final`} />
        <Card className="mb-6 overflow-hidden px-4 py-10 text-center sm:px-10">
          <div className="text-sm font-medium uppercase tracking-widest text-mute">Mästare</div>
          <div className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">{name(view.champion!)}</div>
          <div className="mt-2 text-ink-2">
            Vinnande cirkel{' '}
            <span className="tabular font-semibold" style={{ color: scoreColor(view.final!.target!) }}>
              {fmt(view.final!.target)}
            </span>
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-1 text-sm text-ink-2">
            <span>
              <b>2:a</b> {name(view.runnerUp!)}
            </span>
            {semifinalLosers.length > 0 && (
              <span>
                <b>Semifinaler</b> {semifinalLosers.map(name).join(', ')}
              </span>
            )}
          </div>
        </Card>
        <div className="mb-6">
          <Board game={game} view={view} />
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Button size="lg" onClick={onRematch}>
            <Icon name="refresh" /> Returmatch
          </Button>
          <Button size="lg" variant="secondary" onClick={onChangePlayers}>
            Byt spelare
          </Button>
          <Button size="lg" variant="ghost" onClick={onNewGame}>
            Nytt spel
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
            if (confirm('Avsluta turneringen? Poäng som redan spelats finns kvar i statistiken.')) store.deleteGame(game.id)
          }}
        >
          Avsluta turnering
        </Button>
      </div>

      {stage === 'handoff' || stage === 'countdown' ? (
        <Card className="animate-fade-up px-6 py-14 text-center sm:py-20">
          <div className="text-sm font-medium uppercase tracking-[0.25em] text-mute">{STAGE_LABEL[turn.stage]} · Ge enheten till</div>
          <div className="mt-3 font-display text-5xl font-semibold tracking-tight sm:text-6xl">{player.name}</div>
          <p className="mx-auto mt-4 max-w-md text-ink-2">{turnBrief(game, view, turn)}</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-mute">Ingen tidsgräns. Ta den tid du behöver.</p>
          <Button size="lg" className="mt-8" onClick={() => setStage('countdown')}>
            Jag är redo <Icon name="play" />
          </Button>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="animate-fade-up p-5 sm:p-6">
            <div className="text-sm text-mute">Rita din cirkel. Ingen tidsgräns.</div>
            <div className="font-display text-2xl font-semibold">{player.name}</div>
            {turn.toBeat !== undefined && (
              <div className="mt-1 text-sm text-ink-2">
                Poäng att slå: <b className="tabular">{fmt(turn.toBeat)}</b>
              </div>
            )}
          </Card>
          <AnalysisFlow key={`${game.id}-${game.tournament!.draws.length}`} onResult={onResult} title={`${player.name}, fota din cirkel`} />
        </div>
      )}

      <div className="mt-6">
        <Board game={game} view={view} />
      </div>
    </div>
  )
}
