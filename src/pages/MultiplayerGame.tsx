import { useMemo, useState } from 'react'
import AnalysisFlow from '../components/AnalysisFlow'
import Countdown from '../components/Countdown'
import ResultsDashboard from '../components/ResultsDashboard'
import { ScoreDial } from '../components/charts'
import { Button, Card, Icon, PageHeader, ScoreBadge, Segmented } from '../components/ui'
import { attemptFromResult } from '../lib/attempts'
import type { AnalysisSuccess } from '../lib/pipeline'
import { scoreColor } from '../lib/render'
import { gameStandings, type Standing } from '../lib/stats'
import { store, uid, useStore } from '../lib/storage/localStore'
import type { Attempt, MultiplayerGame as Game } from '../lib/storage/types'
import { MAX_GAME_PLAYERS } from '../lib/storage/validate'
import { newTournament, tournamentView, TOURNAMENT_MIN_PLAYERS } from '../lib/tournament'
import TournamentGame from './TournamentGame'

const MIN_PLAYERS = 2
const MAX_PLAYERS = MAX_GAME_PLAYERS

function Setup({ initialNames, onStart }: { initialNames?: string[]; onStart: (names: string[], rounds: number) => void }) {
  const [names, setNames] = useState<string[]>(initialNames?.length ? initialNames : ['', ''])
  const [rounds, setRounds] = useState<'1' | '2' | '3'>('1')
  const cleaned = names.map((n, i) => n.trim() || `Player ${i + 1}`)
  const dupes = new Set(cleaned.map((n) => n.toLowerCase())).size !== cleaned.length
  const isTournament = names.length >= TOURNAMENT_MIN_PLAYERS
  return (
    <div className="mx-auto max-w-xl">
      <Card className="animate-fade-up p-6 sm:p-8">
        <h2 className="font-display text-2xl font-semibold tracking-tight">New game</h2>
        <p className="mt-1 text-sm text-mute">
          2–{MAX_PLAYERS} players, one device, no time limit. Everyone draws on their own sheet when it’s their turn. With {TOURNAMENT_MIN_PLAYERS} or more players it becomes a
          tournament.
        </p>
        <div className="mt-6 space-y-2.5">
          {names.map((n, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-paper font-display font-semibold text-ink-2">{i + 1}</span>
              <input
                value={n}
                maxLength={24}
                placeholder={`Player ${i + 1}`}
                aria-label={`Player ${i + 1} name`}
                onChange={(e) => setNames((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
                className="h-11 flex-1 rounded-full border border-line bg-paper px-4 outline-none transition-colors focus:border-ink focus:bg-card"
              />
              <button
                type="button"
                aria-label={`Remove player ${i + 1}`}
                disabled={names.length <= MIN_PLAYERS}
                onClick={() => setNames((xs) => xs.filter((_, j) => j !== i))}
                className="flex h-11 w-11 items-center justify-center rounded-full text-mute hover:bg-ink/5 disabled:opacity-25"
              >
                <Icon name="x" size={18} />
              </button>
            </div>
          ))}
        </div>
        <Button variant="ghost" className="mt-3" disabled={names.length >= MAX_PLAYERS} onClick={() => setNames((xs) => [...xs, ''])}>
          <Icon name="plus" size={18} /> Add player {names.length >= MAX_PLAYERS && `(max ${MAX_PLAYERS})`}
        </Button>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
          {isTournament ? (
            <div className="max-w-xs text-sm text-ink-2">
              <b className="text-ink">Tournament</b> · group stage (2 circles each, random order), top 4 to the semifinals, then a 1 vs 1 final.
            </div>
          ) : (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-ink-2">Rounds</span>
              <Segmented
                value={rounds}
                onChange={setRounds}
                options={[
                  { value: '1', label: '1' },
                  { value: '2', label: '2' },
                  { value: '3', label: '3' },
                ]}
              />
            </div>
          )}
          <Button size="lg" disabled={dupes} onClick={() => onStart(cleaned, Number(rounds))}>
            {isTournament ? 'Start tournament' : 'Start game'} <Icon name="arrow" />
          </Button>
        </div>
        {dupes && <p className="mt-3 text-sm text-bad">Each player needs a different name.</p>}
      </Card>
    </div>
  )
}

function StandingsTable({ standings, rounds, highlight }: { standings: Standing[]; rounds: number; highlight?: number }) {
  return (
    <ul className="divide-y divide-line/70">
      {standings.map((s) => (
        <li key={s.playerId} className={`flex items-center gap-3 py-3 ${s.playerIndex === highlight ? 'animate-fade-up' : ''}`}>
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${s.rank === 1 && s.average > 0 ? 'bg-ink text-white' : 'bg-paper text-ink-2'}`}
          >
            {s.rank}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
          {rounds > 1 && (
            <span className="tabular hidden gap-2 text-xs text-mute sm:flex">
              {s.scores.map((x, i) => (
                <span key={i} className="w-10 text-right">
                  {x === null ? '–' : x.toFixed(1)}
                </span>
              ))}
            </span>
          )}
          {s.scores.some((x) => x !== null) ? <ScoreBadge score={s.average} /> : <span className="w-14 text-center text-sm text-mute">—</span>}
        </li>
      ))}
    </ul>
  )
}

function Podium({ standings }: { standings: Standing[] }) {
  const order = [standings[1], standings[0], standings[2]].filter(Boolean)
  const heights = { 1: 'h-40', 2: 'h-28', 3: 'h-20' } as Record<number, string>
  return (
    <div className="flex items-end justify-center gap-3 sm:gap-5">
      {order.map((s) => (
        <div key={s.playerId} className="flex w-28 animate-fade-up flex-col items-center sm:w-36" style={{ animationDelay: `${(3 - s.rank) * 150}ms` }}>
          <div className="mb-2 max-w-full truncate font-display text-lg font-semibold">{s.name}</div>
          <div className="tabular mb-3 text-2xl font-semibold" style={{ color: scoreColor(s.average) }}>
            {s.average.toFixed(1)}
          </div>
          <div
            className={`w-full rounded-t-3xl ${s.rank === 1 ? 'bg-ink text-white' : 'bg-paper text-ink'} ${heights[s.rank] ?? 'h-16'} flex items-start justify-center pt-3 font-display text-3xl font-bold shadow-card`}
          >
            {s.rank}
          </div>
        </div>
      ))}
    </div>
  )
}

type Stage = 'handoff' | 'countdown' | 'draw' | 'result'

export default function MultiplayerGame() {
  const state = useStore()
  const active = useMemo(() => [...state.games].reverse().find((g) => g.status === 'playing') ?? null, [state.games])
  const [viewGameId, setViewGameId] = useState<string | null>(null)
  const finished = viewGameId ? (state.games.find((g) => g.id === viewGameId) ?? null) : null
  const [setupNames, setSetupNames] = useState<string[] | undefined>()
  const [stage, setStage] = useState<Stage>('handoff')
  const [last, setLast] = useState<{ attempt: Attempt; result: AnalysisSuccess; playerIndex: number } | null>(null)
  const [details, setDetails] = useState(false)

  const start = (names: string[], rounds: number, rematchOf?: string) => {
    const players = names.map((n) => {
      const p = store.ensurePlayer(n)
      return { playerId: p.id, name: p.name }
    })
    const tournament = players.length >= TOURNAMENT_MIN_PLAYERS
    const g: Game = tournament
      ? {
          id: uid(),
          createdAt: new Date().toISOString(),
          players,
          rounds: 2,
          attempts: [],
          status: 'playing',
          turn: { player: 0, round: 0 },
          rematchOf,
          format: 'tournament',
          tournament: newTournament(players.length),
        }
      : {
          id: uid(),
          createdAt: new Date().toISOString(),
          players,
          rounds,
          attempts: players.map(() => new Array(rounds).fill(null)),
          status: 'playing',
          turn: { player: 0, round: 0 },
          rematchOf,
        }
    store.saveGame(g)
    setViewGameId(null)
    setStage('handoff')
    setLast(null)
  }

  const onResult = (g: Game) => (r: AnalysisSuccess) => {
    const { player, round } = g.turn
    const p = g.players[player]
    const attempt = attemptFromResult(r, { id: p.playerId, name: p.name }, { mode: 'multiplayer', gameId: g.id, round })
    store.addAttempt(attempt)
    const attempts = g.attempts.map((row, i) => (i === player ? row.map((x, j) => (j === round ? attempt.id : x)) : row))
    let next = { player: player + 1, round }
    if (next.player >= g.players.length) next = { player: 0, round: round + 1 }
    const done = next.round >= g.rounds
    store.saveGame({ ...g, attempts, turn: done ? g.turn : next, status: done ? 'finished' : 'playing' })
    if (done) setViewGameId(g.id)
    setLast({ attempt, result: r, playerIndex: player })
    setDetails(false)
    setStage('result')
  }

  // ── Tournaments (7+ players) have their own flow
  const current = active ?? finished
  if (current?.format === 'tournament') {
    return (
      <TournamentGame
        key={current.id}
        game={current}
        attempts={state.attempts}
        onFinished={() => setViewGameId(current.id)}
        onRematch={() =>
          start(
            current.players.map((p) => p.name),
            current.rounds,
            current.id,
          )
        }
        onChangePlayers={() => {
          setSetupNames(current.players.map((p) => p.name))
          setViewGameId(null)
        }}
        onNewGame={() => {
          setSetupNames(undefined)
          setViewGameId(null)
        }}
      />
    )
  }

  // ── Result of the turn just played (shown for active and just-finished games)
  const resultGame = active ?? finished
  if (stage === 'result' && last && resultGame) {
    const standings = gameStandings(resultGame, state.attempts)
    const isOver = resultGame.status === 'finished'
    const nextName = !isOver ? resultGame.players[resultGame.turn.player].name : null
    return (
      <div className="space-y-6">
        <Card className="animate-fade-up p-6 sm:p-10">
          <div className="grid items-center gap-8 md:grid-cols-[auto_1fr]">
            <div className="mx-auto">
              <ScoreDial score={last.attempt.score} size={200} />
            </div>
            <div className="text-center md:text-left">
              <div className="text-sm font-medium uppercase tracking-widest text-mute">{last.attempt.playerName}</div>
              <h2 className="mt-1 font-display text-4xl font-semibold tracking-tight" style={{ color: scoreColor(last.attempt.score) }}>
                {last.attempt.rating}
              </h2>
              <p className="mt-2 text-ink-2">
                RMS deviation {last.attempt.metrics.rmsDeviationPct.toFixed(2)}% · ellipticity {last.attempt.metrics.ellipticityPct.toFixed(1)}%
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3 md:justify-start">
                {isOver ? (
                  <Button size="lg" onClick={() => setStage('handoff')}>
                    See final results <Icon name="trophy" />
                  </Button>
                ) : (
                  <Button size="lg" onClick={() => setStage('handoff')}>
                    Next: {nextName} <Icon name="arrow" />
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
        <Card className="p-5 sm:p-6">
          <h3 className="mb-1 font-display text-lg font-semibold">Standings</h3>
          <StandingsTable standings={standings} rounds={resultGame.rounds} highlight={last.playerIndex} />
        </Card>
      </div>
    )
  }

  // ── Final leaderboard
  if (!active && finished) {
    const standings = gameStandings(finished, state.attempts)
    return (
      <div>
        <PageHeader title="Final results" subtitle={`${finished.players.length} players · ${finished.rounds} round${finished.rounds > 1 ? 's' : ''} · ranked by average score`} />
        <Card className="mb-6 overflow-hidden px-4 pt-10 sm:px-10">
          <div className="mb-2 text-center text-sm font-medium uppercase tracking-widest text-mute">Winner</div>
          <div className="mb-8 text-center font-display text-4xl font-semibold tracking-tight sm:text-5xl">{standings[0].name}</div>
          <Podium standings={standings} />
        </Card>
        <Card className="mb-6 p-5 sm:p-6">
          <h3 className="mb-1 font-display text-lg font-semibold">Leaderboard</h3>
          <StandingsTable standings={standings} rounds={finished.rounds} />
        </Card>
        <div className="flex flex-wrap justify-center gap-3">
          <Button
            size="lg"
            onClick={() =>
              start(
                finished.players.map((p) => p.name),
                finished.rounds,
                finished.id,
              )
            }
          >
            <Icon name="refresh" /> Rematch
          </Button>
          <Button
            size="lg"
            variant="secondary"
            onClick={() => {
              setSetupNames(finished.players.map((p) => p.name))
              setViewGameId(null)
            }}
          >
            Change players
          </Button>
          <Button
            size="lg"
            variant="ghost"
            onClick={() => {
              setSetupNames(undefined)
              setViewGameId(null)
            }}
          >
            New game
          </Button>
        </div>
      </div>
    )
  }

  // ── Setup
  if (!active) {
    const recent = [...state.games]
      .filter((g) => g.status === 'finished')
      .reverse()
      .slice(0, 5)
    return (
      <div>
        <PageHeader title="Play with friends" subtitle="Local multiplayer on one device. Take turns, no time limit, and find out who draws the roundest circle." />
        <Setup key={setupNames?.join('|') ?? 'new'} initialNames={setupNames} onStart={(n, r) => start(n, r)} />
        {recent.length > 0 && (
          <div className="mx-auto mt-8 max-w-xl">
            <h3 className="mb-2 px-1 text-sm font-medium text-mute">Recent games</h3>
            <Card className="p-2">
              {recent.map((g) => {
                if (g.format === 'tournament') {
                  const scores = new Map(state.attempts.map((a) => [a.id, a.score]))
                  const v = tournamentView(g.tournament!, (id) => scores.get(id))
                  return (
                    <button key={g.id} onClick={() => setViewGameId(g.id)} className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left hover:bg-paper">
                      <span className="min-w-0 truncate">
                        <b>{v.champion !== null ? g.players[v.champion].name : '—'}</b> <span className="text-mute">won the tournament · {g.players.length} players</span>
                      </span>
                      {v.final?.target != null && <ScoreBadge score={v.final.target} />}
                    </button>
                  )
                }
                const s = gameStandings(g, state.attempts)
                return (
                  <button key={g.id} onClick={() => setViewGameId(g.id)} className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left hover:bg-paper">
                    <span className="min-w-0 truncate">
                      <b>{s[0]?.name}</b> <span className="text-mute">won · {g.players.map((p) => p.name).join(', ')}</span>
                    </span>
                    {s[0] && <ScoreBadge score={s[0].average} />}
                  </button>
                )
              })}
            </Card>
          </div>
        )}
      </div>
    )
  }

  // ── Active game turn
  const g = active
  const player = g.players[g.turn.player]
  const standings = gameStandings(g, state.attempts)
  return (
    <div>
      {stage === 'countdown' && <Countdown name={player.name} onDone={() => setStage('draw')} />}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-mute">
          Round {g.turn.round + 1} of {g.rounds} · Turn {g.turn.player + 1} of {g.players.length}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (confirm('End this game? Scores already played are kept in the statistics.')) store.deleteGame(g.id)
          }}
        >
          End game
        </Button>
      </div>

      {stage === 'handoff' || stage === 'countdown' ? (
        <Card className="animate-fade-up px-6 py-14 text-center sm:py-20">
          <div className="text-sm font-medium uppercase tracking-[0.25em] text-mute">Pass the device to</div>
          <div className="mt-3 font-display text-5xl font-semibold tracking-tight sm:text-6xl">{player.name}</div>
          <p className="mx-auto mt-4 max-w-sm text-ink-2">Get your pen and a blank sheet ready, then draw one circle. There’s no time limit, so take your time.</p>
          <Button size="lg" className="mt-8" onClick={() => setStage('countdown')}>
            I’m ready <Icon name="play" />
          </Button>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="animate-fade-up p-5 sm:p-6">
            <div className="text-sm text-mute">Draw your circle now. No time limit.</div>
            <div className="font-display text-2xl font-semibold">{player.name}</div>
          </Card>
          <AnalysisFlow key={`${g.id}-${g.turn.player}-${g.turn.round}`} onResult={onResult(g)} title={`${player.name}, photograph your circle`} />
        </div>
      )}

      <Card className="mt-6 p-5 sm:p-6">
        <h3 className="mb-1 font-display text-lg font-semibold">Standings</h3>
        <StandingsTable standings={standings} rounds={g.rounds} />
      </Card>
    </div>
  )
}
