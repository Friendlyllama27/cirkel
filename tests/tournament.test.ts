import { describe, expect, it } from 'vitest'
import type { Tournament } from '../src/lib/storage/types'
import { validateState } from '../src/lib/storage/validate'
import { classicFinal, newTournament, shuffle, tournamentView } from '../src/lib/tournament'

/** Plays a tournament by feeding each requested turn a score from `pick`. */
function play(t: Tournament, pick: (turn: NonNullable<ReturnType<typeof tournamentView>['next']>, k: number) => number, maxDraws = 200) {
  const scores = new Map<string, number>()
  for (let k = 0; k < maxDraws; k++) {
    const v = tournamentView(t, (id) => scores.get(id))
    if (!v.next) return { view: v, scores }
    const id = `a${k}`
    scores.set(id, pick(v.next, k))
    t.draws.push({ stage: v.next.stage, player: v.next.player, attemptId: id })
  }
  throw new Error('did not finish')
}

const fixed = (order: number[], semiStarters: [0 | 1, 0 | 1] = [0, 0], finalStarter: 0 | 1 = 0): Tournament => ({ groupOrder: order, semiStarters, finalStarter, draws: [] })

describe('tournament', () => {
  it('random setup is a permutation and uses the random source', () => {
    const t = newTournament(8)
    expect([...t.groupOrder].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(shuffle([1, 2, 3], () => 0)).toEqual([2, 3, 1])
    const seen = new Set(Array.from({ length: 200 }, () => newTournament(7).groupOrder.join()))
    expect(seen.size).toBeGreaterThan(100)
    const starters = new Set(Array.from({ length: 100 }, () => newTournament(7).finalStarter))
    expect(starters).toEqual(new Set([0, 1]))
  })

  it('group stage: everyone draws twice in the random order, best circle counts', () => {
    const order = [3, 0, 6, 1, 5, 2, 4]
    const t = fixed(order)
    const seenTurns: number[] = []
    // Player p's circles: round 0 = 50 + p, round 1 = 90 - p for even p (better), 10 for odd p.
    const { view } = play(t, (turn) => {
      if (turn.stage === 'group') {
        seenTurns.push(turn.player)
        return turn.round === 0 ? 50 + turn.player : turn.player % 2 === 0 ? 90 - turn.player : 10
      }
      return 50
    })
    expect(seenTurns).toEqual([...order, ...order])
    // Bests: p0 90, p2 88, p4 86, p6 84, p5 55, p3 53, p1 51
    expect(view.group.map((r) => r.player)).toEqual([0, 2, 4, 6, 5, 3, 1])
    expect(view.group.slice(0, 4).map((r) => r.seed)).toEqual([1, 2, 3, 4])
    expect(view.group[4].seed).toBeNull()
    // Semis: 1 vs 4 and 2 vs 3
    expect(view.semis![0].players).toEqual([0, 6])
    expect(view.semis![1].players).toEqual([2, 4])
  })

  it('semifinals: one circle each, higher score wins, tie goes to the higher seed', () => {
    const t = fixed([0, 1, 2, 3, 4, 5, 6], [1, 0])
    const semiTurns: string[] = []
    const { view } = play(t, (turn) => {
      if (turn.stage === 'group') return 90 - turn.player // seeds 1..4 = players 0..3
      if (turn.stage === 'semi1' || turn.stage === 'semi2') {
        semiTurns.push(`${turn.stage}:${turn.player}`)
        if (turn.stage === 'semi1') return turn.player === 3 ? 80 : 70 // #4 beats #1
        return 60 // tie → #2 advances
      }
      // final: whoever draws first gets 70, the other 60, then challenger fails
      return turn.toBeat === undefined ? 70 : 60
    })
    // semiStarters [1, 0]: semi1 lower seed first, semi2 higher seed first
    expect(semiTurns).toEqual(['semi1:3', 'semi1:0', 'semi2:1', 'semi2:2'])
    expect(view.semis![0].winner).toBe(3)
    expect(view.semis![1].winner).toBe(1)
    expect(view.final!.order).toEqual([3, 1])
  })

  it('final: worse circle challenges until someone fails to beat the leader', () => {
    const t = fixed([0, 1, 2, 3, 4, 5, 6], [0, 0], 1)
    // Final order with finalStarter 1: semi2 winner (player 1) then semi1 winner (player 0).
    const finalScores = [70, 75, 80, 82, 81]
    let f = 0
    const { view } = play(t, (turn) => {
      if (turn.stage === 'group') return 90 - turn.player
      if (turn.stage !== 'final') return turn.player <= 1 ? 90 : 10
      return finalScores[f++]
    })
    const fin = view.final!
    expect(fin.order).toEqual([1, 0])
    expect(fin.draws.map((d) => [d.player, d.score, d.outcome])).toEqual([
      [1, 70, 'opening'],
      [0, 75, 'leads'],
      [1, 80, 'takes-lead'],
      [0, 82, 'takes-lead'],
      [1, 81, 'fails'],
    ])
    expect(view.phase).toBe('done')
    expect(view.champion).toBe(0)
    expect(view.runnerUp).toBe(1)
  })

  it('final: tells the challenger what score to beat', () => {
    const t = fixed([0, 1, 2, 3, 4, 5, 6])
    const asks: (number | undefined)[] = []
    const seq = [60, 70, 65]
    let f = 0
    play(t, (turn) => {
      if (turn.stage !== 'final') return turn.stage === 'group' ? 90 - turn.player : 50
      asks.push(turn.toBeat)
      return seq[f++]
    })
    expect(asks).toEqual([undefined, 60, 70])
  })

  it('ignores draws that do not follow the rules', () => {
    const t = fixed([0, 1, 2, 3, 4, 5, 6])
    t.draws.push({ stage: 'group', player: 0, attemptId: 'x' }, { stage: 'final', player: 1, attemptId: 'y' })
    const v = tournamentView(t, () => 50)
    expect(v.phase).toBe('group')
    expect(v.next).toMatchObject({ stage: 'group', player: 1, round: 0, position: 1 })
  })

  it('2–3 players: no semifinals, group #1 and #2 meet in the final', () => {
    for (const n of [2, 3]) {
      const t = fixed(
        Array.from({ length: n }, (_, i) => i),
        [0, 0],
        1,
      )
      const stages: string[] = []
      const { view } = play(t, (turn) => {
        stages.push(turn.stage)
        if (turn.stage === 'group') return 50 + turn.player * 10 // last player is #1, then the one before
        return turn.player === n - 1 ? 80 : 70
      })
      expect(stages.slice(0, 2 * n).every((s) => s === 'group')).toBe(true)
      expect(stages.slice(2 * n).every((s) => s === 'final')).toBe(true)
      expect(view.semis).toBeNull()
      expect(view.group.filter((r) => r.seed !== null).map((r) => r.player)).toEqual([n - 1, n - 2])
      // finalStarter 1 = seed #2 opens the final
      expect(view.final!.order).toEqual([n - 2, n - 1])
      expect(view.champion).toBe(n - 1)
      expect(view.runnerUp).toBe(n - 2)
    }
  })

  it('4 players: everyone qualifies for the semifinals', () => {
    const { view } = play(fixed([0, 1, 2, 3]), (turn) => (turn.stage === 'group' ? 90 - turn.player : 60))
    expect(view.semis![0].players).toEqual([0, 3])
    expect(view.semis![1].players).toEqual([1, 2])
    expect(view.champion).not.toBeNull()
  })

  it('stored tournaments are validated', () => {
    const base = {
      version: 1,
      meId: 'me',
      players: [{ id: 'me', name: 'You', createdAt: new Date().toISOString() }],
      attempts: [],
    }
    const players = Array.from({ length: 8 }, (_, i) => ({ playerId: `p${i}`, name: `P${i}` }))
    const ok = {
      id: 'g1',
      createdAt: new Date().toISOString(),
      players,
      rounds: 2,
      attempts: [],
      status: 'playing',
      turn: { player: 0, round: 0 },
      format: 'tournament',
      tournament: { groupOrder: [7, 6, 5, 4, 3, 2, 1, 0], semiStarters: [0, 1], finalStarter: 1, draws: [{ stage: 'group', player: 7, attemptId: 'a' }] },
    }
    const bad = [
      { ...ok, id: 'dupe', tournament: { ...ok.tournament, groupOrder: [0, 0, 1, 2, 3, 4, 5, 6] } },
      { ...ok, id: 'stage', tournament: { ...ok.tournament, draws: [{ stage: 'quarter', player: 1, attemptId: 'a' }] } },
      { ...ok, id: 'player', tournament: { ...ok.tournament, draws: [{ stage: 'group', player: 8, attemptId: 'a' }] } },
      { ...ok, id: 'bit', tournament: { ...ok.tournament, finalStarter: 2 } },
      { ...ok, id: 'none', tournament: undefined },
      { ...ok, id: 'many', players: [...players, ...players] },
    ]
    const v = validateState({ ...base, games: [ok, ...bad] })!
    expect(v.games.map((g) => g.id)).toEqual(['g1'])
    expect(v.games[0].tournament!.draws).toHaveLength(1)
  })
})

describe('classic game final (3–6 players)', () => {
  const game = (finalStarter: 0 | 1 | undefined, filled = true) => ({
    id: 'g',
    createdAt: '2026-12-19T00:00:00Z',
    players: ['A', 'B', 'C'].map((n) => ({ playerId: n, name: n })),
    rounds: 1,
    attempts: [[filled ? 'a' : null], ['b'], ['c']],
    status: 'playing' as const,
    turn: { player: 0, round: 0 },
    finalStarter,
    finalDraws: [] as { player: number; attemptId: string }[],
  })

  it('starts only after the rounds, between the top 2, with the drawn starter', () => {
    expect(classicFinal(game(0, false), [2, 1, 0], () => 50)).toBeNull()
    expect(classicFinal(game(undefined), [2, 1, 0], () => 50)).toBeNull()
    expect(classicFinal(game(0), [2, 1, 0], () => 50)!.next).toMatchObject({ player: 2, opponent: 1 })
    expect(classicFinal(game(1), [2, 1, 0], () => 50)!.next).toMatchObject({ player: 1, opponent: 2 })
  })

  it('plays the challenge final to the end', () => {
    const g = game(0)
    const scores: Record<string, number> = { f1: 60, f2: 70, f3: 75, f4: 74 }
    g.finalDraws = [
      { player: 2, attemptId: 'f1' },
      { player: 1, attemptId: 'f2' },
      { player: 2, attemptId: 'f3' },
    ]
    expect(classicFinal(g, [2, 1, 0], (id) => scores[id])!.next).toMatchObject({ player: 1, toBeat: 75 })
    g.finalDraws.push({ player: 1, attemptId: 'f4' })
    const done = classicFinal(g, [2, 1, 0], (id) => scores[id])!
    expect(done.next).toBeNull()
    expect(done.final.winner).toBe(2)
  })

  it('stored final data is validated', () => {
    const base = { version: 1, meId: 'me', players: [{ id: 'me', name: 'You', createdAt: new Date().toISOString() }], attempts: [] }
    const g = {
      ...game(1),
      finalDraws: [
        { player: 0, attemptId: 'x' },
        { player: 9, attemptId: 'y' },
      ],
    }
    const v = validateState({ ...base, games: [g, { ...g, id: 'g2', finalStarter: 5 }] })!
    expect(v.games[0].finalStarter).toBe(1)
    expect(v.games[0].finalDraws).toEqual([{ player: 0, attemptId: 'x' }])
    expect(v.games[1].finalStarter).toBeUndefined()
  })
})
