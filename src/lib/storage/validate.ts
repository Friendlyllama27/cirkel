/**
 * Validates data loaded from localStorage. Anything that doesn't match the
 * expected shape (corrupted, from an old version, or edited by hand) is
 * dropped, so bad data can never crash the app or inject unexpected values
 * into the page (e.g. non-image URLs in <img src>).
 */
import type { Attempt, AttemptMetrics, GamePlayer, MultiplayerGame, Player, StoreState, Tournament, TournamentDraw } from './types'

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length > 0 && v.length <= max
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isDate = (v: unknown): v is string => isStr(v, 40) && !Number.isNaN(Date.parse(v))
const clean = (s: string) => s.slice(0, 24)

const METRIC_KEYS: (keyof AttemptMetrics)[] = [
  'meanRadiusPx',
  'meanAbsDeviationPct',
  'rmsDeviationPct',
  'maxDeviationPct',
  'stdDeviationPct',
  'circularity',
  'ellipticityPct',
  'centerStabilityPct',
  'completeness',
  'largestGapDeg',
  'wobblePct',
  'roughnessPct',
  'corners',
  'effectiveDeviationPct',
]
const RATINGS = new Set(['Excellent', 'Great', 'Good', 'Average', 'Poor'])
/** Thumbnails are always JPEG data URLs created by the app itself. */
const THUMB = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/

function player(v: unknown): Player | null {
  if (!isObj(v) || !isStr(v.id, 64) || !isStr(v.name, 100) || !isDate(v.createdAt)) return null
  return { id: v.id, name: clean(v.name), createdAt: v.createdAt }
}

function attempt(v: unknown): Attempt | null {
  if (!isObj(v) || !isStr(v.id, 64) || !isDate(v.createdAt) || !isStr(v.playerId, 64) || !isStr(v.playerName, 100)) return null
  if (v.mode !== 'solo' && v.mode !== 'multiplayer') return null
  if (!isNum(v.score) || v.score < 0 || v.score > 100 || !isStr(v.rating, 20) || !RATINGS.has(v.rating)) return null
  const m = v.metrics
  if (!isObj(m) || !METRIC_KEYS.every((k) => isNum(m[k]))) return null
  if (!Array.isArray(v.profile) || v.profile.length > 720 || !v.profile.every((x) => x === null || isNum(x))) return null
  const metrics = { ...(Object.fromEntries(METRIC_KEYS.map((k) => [k, m[k]])) as unknown as AttemptMetrics), perspectiveCorrected: m.perspectiveCorrected === true }
  return {
    id: v.id,
    createdAt: v.createdAt,
    playerId: v.playerId,
    playerName: clean(v.playerName),
    mode: v.mode,
    gameId: isStr(v.gameId, 64) ? v.gameId : undefined,
    round: isNum(v.round) ? v.round : undefined,
    score: v.score,
    rating: v.rating,
    metrics,
    profile: v.profile as (number | null)[],
    thumbnail: typeof v.thumbnail === 'string' && v.thumbnail.length < 200_000 && THUMB.test(v.thumbnail) ? v.thumbnail : undefined,
  }
}

export const MAX_GAME_PLAYERS = 12
const STAGES = new Set(['group', 'semi1', 'semi2', 'final'])
const isBit = (v: unknown): v is 0 | 1 => v === 0 || v === 1
const isIndex = (v: unknown, n: number): v is number => isNum(v) && Number.isInteger(v) && v >= 0 && v < n

function tournament(v: unknown, n: number): Tournament | null {
  if (!isObj(v)) return null
  const order = v.groupOrder
  if (!Array.isArray(order) || order.length !== n || !order.every((x) => isIndex(x, n)) || new Set(order).size !== n) return null
  const ss = v.semiStarters
  if (!Array.isArray(ss) || ss.length !== 2 || !ss.every(isBit) || !isBit(v.finalStarter)) return null
  if (!Array.isArray(v.draws) || v.draws.length > 1000) return null
  const draws: TournamentDraw[] = []
  for (const d of v.draws) {
    if (!isObj(d) || typeof d.stage !== 'string' || !STAGES.has(d.stage) || !isIndex(d.player, n) || !isStr(d.attemptId, 64)) return null
    draws.push({ stage: d.stage as TournamentDraw['stage'], player: d.player, attemptId: d.attemptId })
  }
  return { groupOrder: order as number[], semiStarters: [ss[0], ss[1]] as [0 | 1, 0 | 1], finalStarter: v.finalStarter, draws }
}

function game(v: unknown): MultiplayerGame | null {
  if (!isObj(v) || !isStr(v.id, 64) || !isDate(v.createdAt)) return null
  if (!Array.isArray(v.players) || v.players.length < 2 || v.players.length > MAX_GAME_PLAYERS) return null
  const players: GamePlayer[] = []
  for (const p of v.players) {
    if (!isObj(p) || !isStr(p.playerId, 64) || !isStr(p.name, 100)) return null
    players.push({ playerId: p.playerId, name: clean(p.name) })
  }
  if (v.status !== 'playing' && v.status !== 'finished') return null
  if (v.format === 'tournament') {
    const t = tournament(v.tournament, players.length)
    if (!t) return null
    return {
      id: v.id,
      createdAt: v.createdAt,
      players,
      rounds: 2,
      attempts: [],
      status: v.status,
      turn: { player: 0, round: 0 },
      rematchOf: isStr(v.rematchOf, 64) ? v.rematchOf : undefined,
      format: 'tournament',
      tournament: t,
    }
  }
  if (!isNum(v.rounds) || v.rounds < 1 || v.rounds > 3 || !Number.isInteger(v.rounds)) return null
  const rounds = v.rounds
  if (!Array.isArray(v.attempts) || v.attempts.length !== players.length) return null
  for (const row of v.attempts) if (!Array.isArray(row) || row.length !== rounds || !row.every((x) => x === null || isStr(x, 64))) return null
  const t = v.turn
  if (!isObj(t) || !isNum(t.player) || !isNum(t.round) || t.player < 0 || t.player >= players.length || t.round < 0 || t.round >= rounds) return null
  return {
    id: v.id,
    createdAt: v.createdAt,
    players,
    rounds,
    attempts: v.attempts as (string | null)[][],
    status: v.status,
    turn: { player: t.player, round: t.round },
    rematchOf: isStr(v.rematchOf, 64) ? v.rematchOf : undefined,
    ...classicFinal(v, players.length),
  }
}

function classicFinal(v: Record<string, unknown>, n: number): Pick<MultiplayerGame, 'finalStarter' | 'finalDraws'> {
  if (!isBit(v.finalStarter)) return {}
  const draws = Array.isArray(v.finalDraws) && v.finalDraws.length <= 1000 ? v.finalDraws : []
  const finalDraws: { player: number; attemptId: string }[] = []
  for (const d of draws) {
    if (!isObj(d) || !isIndex(d.player, n) || !isStr(d.attemptId, 64)) break
    finalDraws.push({ player: d.player, attemptId: d.attemptId })
  }
  return { finalStarter: v.finalStarter, finalDraws }
}

/** Returns a valid state, or null if the data is unusable as a whole. */
export function validateState(v: unknown): StoreState | null {
  if (!isObj(v) || v.version !== 1 || !isStr(v.meId, 64)) return null
  if (!Array.isArray(v.players) || !Array.isArray(v.attempts) || !Array.isArray(v.games)) return null
  const players = v.players.map(player).filter((p): p is Player => p !== null)
  if (!players.some((p) => p.id === v.meId)) return null
  return {
    version: 1,
    meId: v.meId,
    players,
    attempts: v.attempts.map(attempt).filter((a): a is Attempt => a !== null),
    games: v.games.map(game).filter((g): g is MultiplayerGame => g !== null),
  }
}
