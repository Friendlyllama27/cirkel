/**
 * Leaderboard and statistics computations (pure functions over attempts).
 */
import type { Attempt, MultiplayerGame } from './storage/types'

export interface PlayerSummary {
  playerId: string
  name: string
  attempts: number
  best: number
  average: number
  /** Average of the last up-to-3 attempts minus average of the first up-to-3 (needs ≥ 4 attempts). */
  improvement: number | null
  lastPlayed: string
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

export function byDate(a: Attempt, b: Attempt) {
  return a.createdAt.localeCompare(b.createdAt)
}

export function summarizePlayers(attempts: Attempt[]): PlayerSummary[] {
  const groups = new Map<string, Attempt[]>()
  for (const a of attempts) {
    const g = groups.get(a.playerId) ?? []
    g.push(a)
    groups.set(a.playerId, g)
  }
  return [...groups.entries()].map(([playerId, list]) => {
    const sorted = [...list].sort(byDate)
    const scores = sorted.map((a) => a.score)
    const n = Math.min(3, Math.floor(scores.length / 2))
    return {
      playerId,
      name: sorted[sorted.length - 1].playerName,
      attempts: scores.length,
      best: Math.max(...scores),
      average: mean(scores),
      improvement: scores.length >= 4 ? mean(scores.slice(-n)) - mean(scores.slice(0, n)) : null,
      lastPlayed: sorted[sorted.length - 1].createdAt,
    }
  })
}

export const MIN_ATTEMPTS_FOR_AVERAGE = 3

export function leaderboards(attempts: Attempt[]) {
  const players = summarizePlayers(attempts)
  return {
    highest: [...attempts].sort((a, b) => b.score - a.score || byDate(a, b)).slice(0, 20),
    bestAverage: players.filter((p) => p.attempts >= MIN_ATTEMPTS_FOR_AVERAGE).sort((a, b) => b.average - a.average),
    mostImproved: players.filter((p) => p.improvement !== null).sort((a, b) => (b.improvement as number) - (a.improvement as number)),
    recent: [...attempts].sort((a, b) => byDate(b, a)).slice(0, 20),
  }
}

export interface PersonalStats {
  attempts: Attempt[]
  count: number
  best: Attempt | null
  average: number
  last10Average: number
  /** Linear-regression slope of score per attempt (points per attempt). */
  trendPerAttempt: number
  ratingCounts: Record<string, number>
  averages: { rms: number; ellipticity: number; roughness: number; completeness: number; circularity: number }
  /** Which issue costs the most points on average. */
  weakness: string | null
}

export function personalStats(all: Attempt[], playerId: string): PersonalStats {
  const attempts = all.filter((a) => a.playerId === playerId).sort(byDate)
  const scores = attempts.map((a) => a.score)
  const best = attempts.reduce<Attempt | null>((b, a) => (!b || a.score > b.score ? a : b), null)
  let slope = 0
  if (scores.length >= 2) {
    const xs = scores.map((_, i) => i)
    const mx = mean(xs)
    const my = mean(scores)
    let num = 0
    let den = 0
    xs.forEach((x, i) => {
      num += (x - mx) * (scores[i] - my)
      den += (x - mx) ** 2
    })
    slope = den ? num / den : 0
  }
  const ratingCounts: Record<string, number> = { Excellent: 0, Great: 0, Good: 0, Average: 0, Poor: 0 }
  for (const a of attempts) ratingCounts[a.rating] = (ratingCounts[a.rating] ?? 0) + 1
  const m = (f: (a: Attempt) => number) => mean(attempts.map(f))
  const averages = {
    rms: m((a) => a.metrics.rmsDeviationPct),
    ellipticity: m((a) => a.metrics.ellipticityPct),
    roughness: m((a) => a.metrics.roughnessPct),
    completeness: m((a) => a.metrics.completeness),
    circularity: m((a) => a.metrics.circularity),
  }
  let weakness: string | null = null
  if (attempts.length) {
    // Compare the average size of each error term in "effective deviation" units.
    const terms = [
      { label: 'Oval shape — your circles tend to be stretched in one direction', v: averages.ellipticity / (2 * Math.SQRT2) },
      { label: 'Shaky line — try a slower, more confident stroke', v: averages.roughness },
      {
        label: 'Uneven radius — some parts bulge out or dip in',
        v: Math.sqrt(Math.max(0, averages.rms ** 2 - (averages.ellipticity / (2 * Math.SQRT2)) ** 2 - averages.roughness ** 2)),
      },
      { label: 'Gaps — close the circle where you start and stop', v: (1 - averages.completeness) * 40 },
    ]
    weakness = terms.sort((a, b) => b.v - a.v)[0].label
  }
  return {
    attempts,
    count: attempts.length,
    best,
    average: mean(scores),
    last10Average: mean(scores.slice(-10)),
    trendPerAttempt: slope,
    ratingCounts,
    averages,
    weakness,
  }
}

export interface Standing {
  playerIndex: number
  playerId: string
  name: string
  scores: (number | null)[]
  average: number
  best: number
  complete: boolean
  rank: number
}

/** Rank players in a local game by average score, ties broken by best single score. */
export function gameStandings(game: MultiplayerGame, attempts: Attempt[]): Standing[] {
  const byId = new Map(attempts.map((a) => [a.id, a]))
  const rows = game.players.map((p, i) => {
    const scores = game.attempts[i].map((id) => (id ? (byId.get(id)?.score ?? null) : null))
    const done = scores.filter((s): s is number => s !== null)
    return {
      playerIndex: i,
      playerId: p.playerId,
      name: p.name,
      scores,
      average: mean(done),
      best: done.length ? Math.max(...done) : 0,
      complete: done.length === game.rounds,
      rank: 0,
    }
  })
  rows.sort((a, b) => b.average - a.average || b.best - a.best)
  rows.forEach((r, i) => {
    const prev = rows[i - 1]
    r.rank = prev && prev.average === r.average && prev.best === r.best ? prev.rank : i + 1
  })
  return rows
}
