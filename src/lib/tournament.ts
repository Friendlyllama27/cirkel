/**
 * Tournament rules (pure functions, no UI).
 *
 * - Group stage: every player draws one circle per round, 2 rounds, in a
 *   random order. Each player's best circle counts (ties: second circle,
 *   then drawing order).
 * - Semifinals (4+ players): group #1 vs #4 and #2 vs #3, one circle each.
 *   Higher score wins; a tie goes to the better group seed. With 2–3
 *   players there are no semifinals: the group #1 and #2 meet in the final.
 * - Final: 1 vs 1, random starter, one circle each. The player with the
 *   worse circle gets another chance to beat the other's circle. If they
 *   do, the other player has to beat that one, and so on. The first player
 *   who fails to beat the leading circle loses.
 */
import type { MultiplayerGame, Tournament, TournamentDraw } from './storage/types'

/** From this many players the setup suggests a tournament (the players can still pick a classic game). */
export const TOURNAMENT_DEFAULT_PLAYERS = 7
export const GROUP_ROUNDS = 2
export const SEMIFINALISTS = 4
/** Classic games with this many players or more end with a final between the top 2. */
export const FINAL_MIN_PLAYERS = 3

/** Whether a tournament with `playerCount` players has semifinals (otherwise group #1 and #2 go straight to the final). */
export const hasSemis = (playerCount: number) => playerCount >= SEMIFINALISTS
/** How many players advance from the group stage. */
export const advancing = (playerCount: number) => (hasSemis(playerCount) ? SEMIFINALISTS : 2)

export type Stage = TournamentDraw['stage']

/** Uniform random integer in [0, n). Uses crypto when available. */
export function randomInt(n: number): number {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const limit = Math.floor(0x100000000 / n) * n
    const buf = new Uint32Array(1)
    do crypto.getRandomValues(buf)
    while (buf[0] >= limit)
    return buf[0] % n
  }
  return Math.floor(Math.random() * n)
}

export function shuffle<T>(xs: T[], rnd: (n: number) => number = randomInt): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function newTournament(playerCount: number, rnd: (n: number) => number = randomInt): Tournament {
  return {
    groupOrder: shuffle(
      Array.from({ length: playerCount }, (_, i) => i),
      rnd,
    ),
    semiStarters: [rnd(2) as 0 | 1, rnd(2) as 0 | 1],
    finalStarter: rnd(2) as 0 | 1,
    draws: [],
  }
}

export interface GroupRow {
  player: number
  /** Score per group round (null = not drawn yet). */
  scores: (number | null)[]
  best: number | null
  /** 1-based rank by best circle (only meaningful once scores exist). */
  rank: number
  /** Seed 1–4 once the group stage is over and the player qualified. */
  seed: number | null
}

export interface Match {
  stage: 'semi1' | 'semi2'
  /** Higher seed, lower seed. */
  players: [number, number]
  seeds: [number, number]
  /** Drawing order (player indices). */
  order: [number, number]
  scores: [number | null, number | null]
  winner: number | null
}

export interface FinalDraw {
  player: number
  score: number
  attemptId: string
  /** What happened after this draw. */
  outcome: 'opening' | 'leads' | 'takes-lead' | 'fails'
}

export interface FinalState {
  /** Drawing order of the two opening circles. */
  order: [number, number]
  draws: FinalDraw[]
  /** Player whose circle is currently the one to beat. */
  leader: number | null
  /** Score that the challenger has to beat. */
  target: number | null
  winner: number | null
}

export interface Turn {
  stage: Stage
  player: number
  /** Group stage: 0-based round and position in that round. */
  round?: number
  position?: number
  /** Semis/final: the opponent, and the score to beat if there is one. */
  opponent?: number
  toBeat?: number
}

export interface TournamentView {
  phase: 'group' | 'semi' | 'final' | 'done'
  group: GroupRow[]
  semis: [Match, Match] | null
  final: FinalState | null
  next: Turn | null
  champion: number | null
  runnerUp: number | null
}

/**
 * Replays `t.draws` against the rules and returns the current state. Draws
 * that don't match the expected sequence (corrupted data) and anything after
 * them are ignored. `scoreOf` returns an attempt's score; a missing attempt
 * (e.g. deleted from statistics) counts as 0.
 */
export function tournamentView(t: Tournament, scoreOf: (attemptId: string) => number | null | undefined): TournamentView {
  const n = t.groupOrder.length
  const score = (id: string) => scoreOf(id) ?? 0
  let i = 0
  const take = (stage: Stage, player: number): TournamentDraw | null => {
    const d = t.draws[i]
    if (!d || d.stage !== stage || d.player !== player) return null
    i++
    return d
  }

  // ── Group stage
  const rows: GroupRow[] = t.groupOrder.map((player) => ({ player, scores: new Array(GROUP_ROUNDS).fill(null), best: null, rank: 0, seed: null }))
  const rowOf = new Map(rows.map((r) => [r.player, r]))
  const rankGroup = () => {
    const sorted = [...rows].sort((a, b) => {
      const [a1, a2] = sortedScores(a)
      const [b1, b2] = sortedScores(b)
      return b1 - a1 || b2 - a2 || t.groupOrder.indexOf(a.player) - t.groupOrder.indexOf(b.player)
    })
    sorted.forEach((r, k) => (r.rank = k + 1))
    return sorted
  }
  for (let round = 0; round < GROUP_ROUNDS; round++) {
    for (let position = 0; position < n; position++) {
      const player = t.groupOrder[position]
      const d = take('group', player)
      if (!d) {
        return { phase: 'group', group: rankGroup(), semis: null, final: null, next: { stage: 'group', player, round, position }, champion: null, runnerUp: null }
      }
      const row = rowOf.get(player)!
      row.scores[round] = score(d.attemptId)
      row.best = Math.max(row.best ?? -Infinity, row.scores[round]!)
    }
  }
  const group = rankGroup()
  group.slice(0, advancing(n)).forEach((r, k) => (r.seed = k + 1))
  const bySeed = group.map((r) => r.player)

  // ── 2–3 players: no semifinals, seed 1 and 2 meet in the final
  if (!hasSemis(n)) {
    const finalists: [number, number] = [bySeed[0], bySeed[1]]
    return finalPhase(t, finalists, group, null, i, score)
  }

  // ── Semifinals
  const semis: [Match, Match] = [makeMatch('semi1', [bySeed[0], bySeed[3]], [1, 4], t.semiStarters[0]), makeMatch('semi2', [bySeed[1], bySeed[2]], [2, 3], t.semiStarters[1])]
  for (const m of semis) {
    for (const player of m.order) {
      const d = take(m.stage, player)
      if (!d) {
        const other = m.players[0] === player ? m.players[1] : m.players[0]
        const otherScore = m.scores[m.players.indexOf(other)]
        return { phase: 'semi', group, semis, final: null, next: { stage: m.stage, player, opponent: other, toBeat: otherScore ?? undefined }, champion: null, runnerUp: null }
      }
      m.scores[m.players.indexOf(player)] = score(d.attemptId)
    }
    const [a, b] = m.scores as [number, number]
    m.winner = b > a ? m.players[1] : m.players[0]
  }

  return finalPhase(t, [semis[0].winner!, semis[1].winner!], group, semis, i, score)
}

function finalPhase(t: Tournament, finalists: [number, number], group: GroupRow[], semis: [Match, Match] | null, i: number, score: (id: string) => number): TournamentView {
  const order: [number, number] = t.finalStarter === 0 ? finalists : [finalists[1], finalists[0]]
  const rest: FinalDrawInput[] = []
  for (const d of t.draws.slice(i)) {
    if (d.stage !== 'final') break
    rest.push(d)
  }
  const { final, next } = finalDuel(order, rest, score)
  return {
    phase: next ? 'final' : 'done',
    group,
    semis,
    final,
    next,
    champion: final.winner,
    runnerUp: final.winner === null ? null : order[0] === final.winner ? order[1] : order[0],
  }
}

export interface FinalDrawInput {
  player: number
  attemptId: string
}

/**
 * 1 vs 1 final. Both players draw one circle (order[0] first). The player
 * with the worse circle then has to beat the other's circle; if they do,
 * the roles swap, until someone fails. Equal score = not beaten (on an
 * opening tie the first drawer leads). Draws that don't follow the
 * sequence, and anything after them, are ignored.
 */
export function finalDuel(order: [number, number], draws: FinalDrawInput[], score: (attemptId: string) => number): { final: FinalState; next: Turn | null } {
  const final: FinalState = { order, draws: [], leader: null, target: null, winner: null }
  const other = (p: number) => (p === order[0] ? order[1] : order[0])
  let i = 0
  const take = (player: number) => {
    const d = draws[i]
    if (!d || d.player !== player) return null
    i++
    return d
  }

  // Opening circles: both players draw once.
  for (const player of order) {
    const d = take(player)
    if (!d) return { final, next: { stage: 'final', player, opponent: other(player), toBeat: final.draws[0]?.score } }
    final.draws.push({ player, score: score(d.attemptId), attemptId: d.attemptId, outcome: 'opening' })
  }
  const [o1, o2] = final.draws
  final.leader = o2.score > o1.score ? o2.player : o1.player
  final.target = Math.max(o1.score, o2.score)
  final.draws[final.leader === o1.player ? 0 : 1].outcome = 'leads'

  // Challenges until someone fails to beat the leading circle.
  for (;;) {
    const challenger = other(final.leader)
    const d = take(challenger)
    if (!d) return { final, next: { stage: 'final', player: challenger, opponent: final.leader, toBeat: final.target } }
    const s = score(d.attemptId)
    if (s > final.target) {
      final.draws.push({ player: challenger, score: s, attemptId: d.attemptId, outcome: 'takes-lead' })
      final.leader = challenger
      final.target = s
    } else {
      final.draws.push({ player: challenger, score: s, attemptId: d.attemptId, outcome: 'fails' })
      final.winner = final.leader
      return { final, next: null }
    }
  }
}

/**
 * The top-2 final of a classic game, or null if the game has no final or
 * the regular rounds aren't finished. `ranking` = player indices, best first.
 */
export function classicFinal(game: MultiplayerGame, ranking: number[], scoreOf: (attemptId: string) => number | null | undefined) {
  if (game.format === 'tournament' || game.finalStarter === undefined || ranking.length < 2) return null
  if (!game.attempts.every((row) => row.every((x) => x !== null))) return null
  const order: [number, number] = game.finalStarter === 0 ? [ranking[0], ranking[1]] : [ranking[1], ranking[0]]
  return finalDuel(order, game.finalDraws ?? [], (id) => scoreOf(id) ?? 0)
}

function sortedScores(r: GroupRow): [number, number] {
  const s = r.scores.filter((x): x is number => x !== null).sort((a, b) => b - a)
  return [s[0] ?? -1, s[1] ?? -1]
}

function makeMatch(stage: 'semi1' | 'semi2', players: [number, number], seeds: [number, number], starter: 0 | 1): Match {
  return {
    stage,
    players,
    seeds,
    order: starter === 0 ? players : [players[1], players[0]],
    scores: [null, null],
    winner: null,
  }
}

export const STAGE_LABEL: Record<Stage, string> = {
  group: 'Gruppspel',
  semi1: 'Semifinal 1',
  semi2: 'Semifinal 2',
  final: 'Final',
}
