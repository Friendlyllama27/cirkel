import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { checkImageLimits, readImageSize } from '../src/lib/imageHeader'
import { createLocalStore } from '../src/lib/storage/localStore'
import { validateState } from '../src/lib/storage/validate'

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(initial))
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

describe('image header limits', () => {
  it('reads PNG dimensions', () => {
    const png = PNG.sync.write(Object.assign(new PNG({ width: 321, height: 123 }), {}))
    expect(readImageSize(new Uint8Array(png))).toEqual({ width: 321, height: 123 })
  })

  it('reads JPEG dimensions after an APP segment', () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x75, 0x30, 0x9c, 0x40, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(readImageSize(bytes)).toEqual({ width: 40000, height: 30000 })
  })

  it('reads WEBP (VP8X) dimensions', () => {
    const b = new Uint8Array(30)
    b.set(
      [...'RIFF'].map((c) => c.charCodeAt(0)),
      0,
    )
    b.set(
      [...'WEBPVP8X'].map((c) => c.charCodeAt(0)),
      8,
    )
    // width-1 = 1999 (0x07CF), height-1 = 1499 (0x05DB), 24-bit little endian
    b.set([0xcf, 0x07, 0x00, 0xdb, 0x05, 0x00], 24)
    expect(readImageSize(b)).toEqual({ width: 2000, height: 1500 })
  })

  it('rejects decompression bombs and huge files, accepts normal photos', () => {
    expect(checkImageLimits(5_000_000, { width: 4032, height: 3024 })).toBeNull()
    expect(checkImageLimits(10_000, { width: 40000, height: 30000 })).toMatch(/too large/)
    expect(checkImageLimits(60 * 1024 * 1024, null)).toMatch(/too large/)
    expect(readImageSize(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})

describe('stored data validation', () => {
  const good = () => {
    const s = createLocalStore(memoryStorage())
    const me = s.getState().players[0]
    s.addAttempt({
      id: 'a1',
      createdAt: new Date().toISOString(),
      playerId: me.id,
      playerName: me.name,
      mode: 'solo',
      score: 88.2,
      rating: 'Great',
      metrics: {
        meanRadiusPx: 200,
        meanAbsDeviationPct: 1,
        rmsDeviationPct: 1.2,
        maxDeviationPct: 3,
        stdDeviationPct: 1.2,
        circularity: 0.99,
        ellipticityPct: 2,
        centerStabilityPct: 0.5,
        completeness: 1,
        largestGapDeg: 0,
        wobblePct: 0.5,
        roughnessPct: 0.2,
        corners: 0,
        effectiveDeviationPct: 1.4,
        perspectiveCorrected: false,
      },
      profile: [0.1, null, -0.2],
      thumbnail: 'data:image/jpeg;base64,AAAA',
    })
    return JSON.parse(JSON.stringify(s.getState()))
  }

  it('keeps valid data unchanged', () => {
    const g = good()
    expect(validateState(g)).toEqual(g)
  })

  it('starts fresh instead of crashing on corrupted storage', () => {
    for (const raw of ['{not json', '42', 'null', '{"version":1}', JSON.stringify({ ...good(), meId: 'nobody' })]) {
      const s = createLocalStore(memoryStorage({ 'circle-challenge:v1': raw }))
      expect(s.getState().attempts).toEqual([])
      expect(s.getState().players).toHaveLength(1)
    }
  })

  it('drops malformed attempts and unsafe thumbnails, keeps the rest', () => {
    const g = good()
    g.attempts.push({ ...g.attempts[0], id: 'bad', score: 'NaN' })
    g.attempts.push({ ...g.attempts[0], id: 'bad2', metrics: null })
    g.attempts.push({ ...g.attempts[0], id: 'js', thumbnail: 'javascript:alert(1)' })
    g.attempts.push({ ...g.attempts[0], id: 'svg', thumbnail: 'data:image/svg+xml;base64,PHN2Zz4=' })
    g.attempts.push({ ...g.attempts[0], id: 'long', playerName: 'x'.repeat(90) })
    const v = validateState(g)!
    expect(v.attempts.map((a) => a.id)).toEqual(['a1', 'js', 'svg', 'long'])
    expect(v.attempts.find((a) => a.id === 'js')!.thumbnail).toBeUndefined()
    expect(v.attempts.find((a) => a.id === 'svg')!.thumbnail).toBeUndefined()
    expect(v.attempts.find((a) => a.id === 'long')!.playerName).toHaveLength(24)
  })

  it('drops malformed games', () => {
    const g = good()
    const p = g.players[0]
    const game = {
      id: 'g1',
      createdAt: g.attempts[0].createdAt,
      players: [
        { playerId: p.id, name: 'A' },
        { playerId: 'x', name: 'B' },
      ],
      rounds: 1,
      attempts: [[null], [null]],
      status: 'playing',
      turn: { player: 0, round: 0 },
    }
    g.games = [game, { ...game, id: 'g2', turn: { player: 9, round: 0 } }, { ...game, id: 'g3', attempts: [[null]] }]
    expect(validateState(g)!.games.map((x) => x.id)).toEqual(['g1'])
  })
})
