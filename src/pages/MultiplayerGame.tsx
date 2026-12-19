import { useMemo, useState } from 'react'
import AnalysisFlow from '../components/AnalysisFlow'
import Countdown from '../components/Countdown'
import ResultsDashboard from '../components/ResultsDashboard'
import { ScoreDial } from '../components/charts'
import { Button, Card, Icon, PageHeader, ScoreBadge, Segmented } from '../components/ui'
import { ratingLabel } from '../lib/analysis/scoreCalculator'
import { attemptFromResult } from '../lib/attempts'
import type { AnalysisSuccess } from '../lib/pipeline'
import { scoreColor } from '../lib/render'
import { gameStandings, type Standing } from '../lib/stats'
import { store, uid, useStore } from '../lib/storage/localStore'
import type { Attempt, MultiplayerGame as Game } from '../lib/storage/types'
import { MAX_GAME_PLAYERS } from '../lib/storage/validate'
import { advancing, classicFinal, FINAL_MIN_PLAYERS, hasSemis, newTournament, randomInt, tournamentView, TOURNAMENT_DEFAULT_PLAYERS, type FinalState } from '../lib/tournament'
import TournamentGame, { FinalLog } from './TournamentGame'

const MIN_PLAYERS = 2
const MAX_PLAYERS = MAX_GAME_PLAYERS

type Format = NonNullable<Game['format']>
const defaultFormat = (playerCount: number): Format => (playerCount >= TOURNAMENT_DEFAULT_PLAYERS ? 'tournament' : 'classic')

function tournamentSummary(playerCount: number) {
  return hasSemis(playerCount)
    ? `gruppspel (2 cirklar var, slumpad ordning), de ${advancing(playerCount)} bästa till semifinal, sedan en final 1 mot 1.`
    : 'gruppspel (2 cirklar var, slumpad ordning), sedan möts de 2 bästa i en final 1 mot 1.'
}

function Setup({ initialNames, initialFormat, onStart }: { initialNames?: string[]; initialFormat?: Format; onStart: (names: string[], rounds: number, format: Format) => void }) {
  const [names, setNames] = useState<string[]>(initialNames?.length ? initialNames : ['', ''])
  const [rounds, setRounds] = useState<'1' | '2' | '3'>('1')
  /** null = not picked yet, follow the player count. */
  const [picked, setPicked] = useState<Format | null>(initialFormat ?? null)
  const cleaned = names.map((n, i) => n.trim() || `Spelare ${i + 1}`)
  const dupes = new Set(cleaned.map((n) => n.toLowerCase())).size !== cleaned.length
  const format = picked ?? defaultFormat(names.length)
  const isTournament = format === 'tournament'
  return (
    <div className="mx-auto max-w-xl">
      <Card className="animate-fade-up p-6 sm:p-8">
        <h2 className="font-display text-2xl font-semibold tracking-tight">Nytt spel</h2>
        <p className="mt-1 text-sm text-mute">
          2–{MAX_PLAYERS} spelare, en enhet, ingen tidsgräns. Alla ritar på sitt eget ark när det är deras tur.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-ink-2">Spelform</span>
          <Segmented
            value={format}
            onChange={setPicked}
            options={[
              { value: 'classic', label: 'Vanlig tävling' },
              { value: 'tournament', label: 'Turnering' },
            ]}
          />
        </div>
        <div className="mt-6 space-y-2.5">
          {names.map((n, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-paper font-display font-semibold text-ink-2">{i + 1}</span>
              <input
                value={n}
                maxLength={24}
                placeholder={`Spelare ${i + 1}`}
                aria-label={`Namn på spelare ${i + 1}`}
                onChange={(e) => setNames((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
                className="h-11 flex-1 rounded-full border border-line bg-paper px-4 outline-none transition-colors focus:border-ink focus:bg-card"
              />
              <button
                type="button"
                aria-label={`Ta bort spelare ${i + 1}`}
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
          <Icon name="plus" size={18} /> Lägg till spelare {names.length >= MAX_PLAYERS && `(max ${MAX_PLAYERS})`}
        </Button>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
          {isTournament ? (
            <div className="max-w-xs text-sm text-ink-2">
              <b className="text-ink">Turnering</b> · {tournamentSummary(names.length)}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-ink-2">Omgångar</span>
              <Segmented
                value={rounds}
                onChange={setRounds}
                options={[
                  { value: '1', label: '1' },
                  { value: '2', label: '2' },
                  { value: '3', label: '3' },
                ]}
              />
              {names.length >= FINAL_MIN_PLAYERS && <span className="text-ink-2">+ final för de 2 bästa</span>}
            </div>
          )}
          <Button size="lg" disabled={dupes} onClick={() => onStart(cleaned, Number(rounds), format)}>
            {isTournament ? 'Starta turnering' : 'Starta spel'} <Icon name="arrow" />
          </Button>
        </div>
        {dupes && <p className="mt-3 text-sm text-bad">Alla spelare måste ha olika namn.</p>}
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
  const [setupFormat, setSetupFormat] = useState<Format | undefined>()
  const [stage, setStage] = useState<Stage>('handoff')
  const [last, setLast] = useState<{ attempt: Attempt; result: AnalysisSuccess; playerIndex: number; finalBefore: FinalState | null } | null>(null)
  const [details, setDetails] = useState(false)

  const start = (names: string[], rounds: number, format: Format, rematchOf?: string) => {
    const players = names.map((n) => {
      const p = store.ensurePlayer(n)
      return { playerId: p.id, name: p.name }
    })
    const tournament = format === 'tournament'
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
          ...(players.length >= FINAL_MIN_PLAYERS ? { finalStarter: randomInt(2) as 0 | 1, finalDraws: [] } : {}),
        }
    store.saveGame(g)
    setViewGameId(null)
    setStage('handoff')
    setLast(null)
  }

  /** The top-2 final of a classic game (null until the rounds are done, or if the game has none). */
  const finalOf = (g: Game, extra?: Attempt) => {
    const attempts = extra ? [...state.attempts, extra] : state.attempts
    const scores = new Map(attempts.map((a) => [a.id, a.score]))
    return classicFinal(
      g,
      gameStandings(g, attempts).map((s) => s.playerIndex),
      (id) => scores.get(id),
    )
  }

  const onResult = (g: Game) => (r: AnalysisSuccess) => {
    const fin = finalOf(g)
    if (fin?.next) {
      const player = fin.next.player
      const p = g.players[player]
      const finalDraws = [...(g.finalDraws ?? [])]
      const attempt = attemptFromResult(r, { id: p.playerId, name: p.name }, { mode: 'multiplayer', gameId: g.id, round: g.rounds + finalDraws.length })
      store.addAttempt(attempt)
      finalDraws.push({ player, attemptId: attempt.id })
      const done = !finalOf({ ...g, finalDraws }, attempt)?.next
      store.saveGame({ ...g, finalDraws, status: done ? 'finished' : 'playing' })
      if (done) setViewGameId(g.id)
      setLast({ attempt, result: r, playerIndex: player, finalBefore: fin.final })
      setDetails(false)
      setStage('result')
      return
    }
    const { player, round } = g.turn
    const p = g.players[player]
    const attempt = attemptFromResult(r, { id: p.playerId, name: p.name }, { mode: 'multiplayer', gameId: g.id, round })
    store.addAttempt(attempt)
    const attempts = g.attempts.map((row, i) => (i === player ? row.map((x, j) => (j === round ? attempt.id : x)) : row))
    let next = { player: player + 1, round }
    if (next.player >= g.players.length) next = { player: 0, round: round + 1 }
    const roundsDone = next.round >= g.rounds
    const done = roundsDone && g.finalStarter === undefined
    store.saveGame({ ...g, attempts, turn: roundsDone ? g.turn : next, status: done ? 'finished' : 'playing' })
    if (done) setViewGameId(g.id)
    setLast({ attempt, result: r, playerIndex: player, finalBefore: null })
    setDetails(false)
    setStage('result')
  }

  // ── Tournaments have their own flow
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
            'tournament',
            current.id,
          )
        }
        onChangePlayers={() => {
          setSetupNames(current.players.map((p) => p.name))
          setSetupFormat('tournament')
          setViewGameId(null)
        }}
        onNewGame={() => {
          setSetupNames(undefined)
          setSetupFormat(undefined)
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
    const fin = finalOf(resultGame)
    const nextName = isOver ? null : resultGame.players[fin?.next ? fin.next.player : resultGame.turn.player].name
    const outcome = fin ? finalOutcome(resultGame.players, last.finalBefore, fin.final, fin.next) : null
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
                {ratingLabel(last.attempt.rating)}
              </h2>
              <p className="mt-2 text-ink-2">
                RMS-avvikelse {last.attempt.metrics.rmsDeviationPct.toFixed(2)}% · ellipticitet {last.attempt.metrics.ellipticityPct.toFixed(1)}%
              </p>
              {outcome && (
                <div className="mt-4 rounded-2xl bg-paper px-4 py-3">
                  <div className="font-display text-xl font-semibold">{outcome.title}</div>
                  <div className="text-sm text-ink-2">{outcome.body}</div>
                </div>
              )}
              <div className="mt-6 flex flex-wrap justify-center gap-3 md:justify-start">
                {isOver ? (
                  <Button size="lg" onClick={() => setStage('handoff')}>
                    Se slutresultatet <Icon name="trophy" />
                  </Button>
                ) : (
                  <Button size="lg" onClick={() => setStage('handoff')}>
                    Nästa: {nextName} <Icon name="arrow" />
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
        {fin && (
          <Card className="p-5 sm:p-6">
            <FinalLog players={resultGame.players} final={fin.final} />
          </Card>
        )}
        <Card className="p-5 sm:p-6">
          <h3 className="mb-1 font-display text-lg font-semibold">Ställning</h3>
          <StandingsTable standings={standings} rounds={resultGame.rounds} highlight={last.finalBefore ? undefined : last.playerIndex} />
        </Card>
      </div>
    )
  }

  // ── Final leaderboard
  if (!active && finished) {
    const standings = gameStandings(finished, state.attempts)
    const fin = finalOf(finished)
    const champion = fin?.final.winner ?? null
    const rounds = `${finished.rounds} ${finished.rounds > 1 ? 'omgångar' : 'omgång'}`
    return (
      <div>
        <PageHeader
          title="Slutresultat"
          subtitle={
            champion !== null
              ? `${finished.players.length} spelare · ${rounds}, sedan en final för de 2 bästa`
              : `${finished.players.length} spelare · ${rounds} · rankade efter snittpoäng`
          }
        />
        {fin && champion !== null ? (
          <div className="mb-6 grid gap-6 md:grid-cols-[1fr_minmax(0,22rem)]">
            <Card className="flex flex-col items-center justify-center px-4 py-10 text-center">
              <div className="text-sm font-medium uppercase tracking-widest text-mute">Vinnare</div>
              <div className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">{finished.players[champion].name}</div>
              <div className="mt-2 text-ink-2">
                Vann finalen mot {finished.players[fin.final.order[0] === champion ? fin.final.order[1] : fin.final.order[0]].name} med{' '}
                <span className="tabular font-semibold" style={{ color: scoreColor(fin.final.target!) }}>
                  {fin.final.target!.toFixed(1)}
                </span>
              </div>
            </Card>
            <Card className="p-5 sm:p-6">
              <FinalLog players={finished.players} final={fin.final} />
            </Card>
          </div>
        ) : (
          <Card className="mb-6 overflow-hidden px-4 pt-10 sm:px-10">
            <div className="mb-2 text-center text-sm font-medium uppercase tracking-widest text-mute">Vinnare</div>
            <div className="mb-8 text-center font-display text-4xl font-semibold tracking-tight sm:text-5xl">{standings[0].name}</div>
            <Podium standings={standings} />
          </Card>
        )}
        <Card className="mb-6 p-5 sm:p-6">
          <h3 className="mb-1 font-display text-lg font-semibold">Resultattavla</h3>
          <StandingsTable standings={standings} rounds={finished.rounds} />
        </Card>
        <div className="flex flex-wrap justify-center gap-3">
          <Button
            size="lg"
            onClick={() =>
              start(
                finished.players.map((p) => p.name),
                finished.rounds,
                'classic',
                finished.id,
              )
            }
          >
            <Icon name="refresh" /> Returmatch
          </Button>
          <Button
            size="lg"
            variant="secondary"
            onClick={() => {
              setSetupNames(finished.players.map((p) => p.name))
              setSetupFormat('classic')
              setViewGameId(null)
            }}
          >
            Byt spelare
          </Button>
          <Button
            size="lg"
            variant="ghost"
            onClick={() => {
              setSetupNames(undefined)
              setSetupFormat(undefined)
          setSetupFormat(undefined)
              setViewGameId(null)
            }}
          >
            Nytt spel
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
        <PageHeader title="Spela med vänner" subtitle="Lokalt flerspelarläge på en enhet. Turas om, utan tidsgräns, och ta reda på vem som ritar den rundaste cirkeln." />
        <Setup key={`${setupFormat}:${setupNames?.join('|') ?? 'new'}`} initialNames={setupNames} initialFormat={setupFormat} onStart={(n, r, f) => start(n, r, f)} />
        {recent.length > 0 && (
          <div className="mx-auto mt-8 max-w-xl">
            <h3 className="mb-2 px-1 text-sm font-medium text-mute">Senaste spel</h3>
            <Card className="p-2">
              {recent.map((g) => {
                if (g.format === 'tournament') {
                  const scores = new Map(state.attempts.map((a) => [a.id, a.score]))
                  const v = tournamentView(g.tournament!, (id) => scores.get(id))
                  return (
                    <button key={g.id} onClick={() => setViewGameId(g.id)} className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left hover:bg-paper">
                      <span className="min-w-0 truncate">
                        <b>{v.champion !== null ? g.players[v.champion].name : '—'}</b> <span className="text-mute">vann turneringen · {g.players.length} spelare</span>
                      </span>
                      {v.final?.target != null && <ScoreBadge score={v.final.target} />}
                    </button>
                  )
                }
                const s = gameStandings(g, state.attempts)
                const champ = finalOf(g)?.final
                if (champ?.winner != null)
                  return (
                    <button key={g.id} onClick={() => setViewGameId(g.id)} className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left hover:bg-paper">
                      <span className="min-w-0 truncate">
                        <b>{g.players[champ.winner].name}</b> <span className="text-mute">vann finalen · {g.players.map((p) => p.name).join(', ')}</span>
                      </span>
                      <ScoreBadge score={champ.target!} />
                    </button>
                  )
                return (
                  <button key={g.id} onClick={() => setViewGameId(g.id)} className="flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left hover:bg-paper">
                    <span className="min-w-0 truncate">
                      <b>{s[0]?.name}</b> <span className="text-mute">vann · {g.players.map((p) => p.name).join(', ')}</span>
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
  const fin = finalOf(g)
  const finalTurn = fin?.next ?? null
  const player = g.players[finalTurn ? finalTurn.player : g.turn.player]
  const standings = gameStandings(g, state.attempts)
  return (
    <div>
      {stage === 'countdown' && <Countdown name={player.name} onDone={() => setStage('draw')} />}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-mute">
          {finalTurn
            ? `Final · ${g.players[fin!.final.order[0]].name} mot ${g.players[fin!.final.order[1]].name}`
            : `Omgång ${g.turn.round + 1} av ${g.rounds} · Tur ${g.turn.player + 1} av ${g.players.length}`}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (confirm('Avsluta spelet? Poäng som redan spelats finns kvar i statistiken.')) store.deleteGame(g.id)
          }}
        >
          Avsluta spel
        </Button>
      </div>

      {stage === 'handoff' || stage === 'countdown' ? (
        <Card className="animate-fade-up px-6 py-14 text-center sm:py-20">
          <div className="text-sm font-medium uppercase tracking-[0.25em] text-mute">{finalTurn ? 'Final · ' : ''}Ge enheten till</div>
          <div className="mt-3 font-display text-5xl font-semibold tracking-tight sm:text-6xl">{player.name}</div>
          <p className="mx-auto mt-4 max-w-md text-ink-2">
            {finalTurn ? finalBrief(g.players, fin!.final, finalTurn) : 'Ta fram pennan och ett tomt ark och rita en cirkel. Det finns ingen tidsgräns, så ta den tid du behöver.'}
          </p>
          <Button size="lg" className="mt-8" onClick={() => setStage('countdown')}>
            Jag är redo <Icon name="play" />
          </Button>
        </Card>
      ) : (
        <div className="space-y-5">
          <Card className="animate-fade-up p-5 sm:p-6">
            <div className="text-sm text-mute">Rita din cirkel nu. Ingen tidsgräns.</div>
            <div className="font-display text-2xl font-semibold">{player.name}</div>
            {finalTurn?.toBeat !== undefined && (
              <div className="mt-1 text-sm text-ink-2">
                Poäng att slå: <b className="tabular">{finalTurn.toBeat.toFixed(1)}</b>
              </div>
            )}
          </Card>
          <AnalysisFlow key={`${g.id}-${g.turn.player}-${g.turn.round}-${g.finalDraws?.length ?? 0}`} onResult={onResult(g)} title={`${player.name}, fota din cirkel`} />
        </div>
      )}

      {fin && (
        <Card className="mt-6 p-5 sm:p-6">
          <FinalLog players={g.players} final={fin.final} />
        </Card>
      )}
      <Card className="mt-6 p-5 sm:p-6">
        <h3 className="mb-1 font-display text-lg font-semibold">Ställning</h3>
        {g.finalStarter !== undefined && !fin && <p className="mb-2 text-xs text-mute">De 2 bästa efter omgångarna spelar en final.</p>}
        <StandingsTable standings={standings} rounds={g.rounds} />
      </Card>
    </div>
  )
}

type Players = Game['players']

function finalBrief(players: Players, f: FinalState, t: { player: number; opponent?: number; toBeat?: number }) {
  const name = (i: number) => players[i].name
  if (f.draws.length === 0) return `De 2 bästa möts i finalen. Lottningen avgjorde att ${name(t.player)} börjar. En cirkel var till att börja med, ingen tidsgräns.`
  if (f.draws.length === 1) return `${name(t.opponent!)} fick ${t.toBeat!.toFixed(1)}. Nu är det din tur.`
  return `${name(t.opponent!)} leder med ${t.toBeat!.toFixed(1)}. Slå det för att ta ledningen, annars vinner ${name(t.opponent!)} finalen.`
}

/** What just happened in (or before) the final, shown after a circle. */
function finalOutcome(players: Players, before: FinalState | null, after: FinalState, next: { player: number; toBeat?: number } | null) {
  const name = (i: number) => players[i].name
  if (!before)
    return {
      title: `Final: ${name(after.order[0])} mot ${name(after.order[1])}`,
      body: `De 2 bästa efter omgångarna möts i finalen. ${name(after.order[0])} börjar (lottat).`,
    }
  if (!next) {
    const loser = after.order[0] === after.winner ? after.order[1] : after.order[0]
    return { title: `${name(after.winner!)} vinner finalen!`, body: `${name(loser)} kunde inte slå ${after.target!.toFixed(1)}.` }
  }
  const lastDraw = after.draws[after.draws.length - 1]
  if (lastDraw.outcome === 'takes-lead') return { title: `${name(lastDraw.player)} tar ledningen!`, body: `${name(next.player)} måste nu slå ${next.toBeat!.toFixed(1)}.` }
  if (after.draws.length === 2) return { title: `${name(after.leader!)} leder`, body: `${name(next.player)} får en ny chans att slå ${next.toBeat!.toFixed(1)}.` }
  return null
}
