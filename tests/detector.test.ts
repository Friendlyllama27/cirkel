import { describe, expect, it } from 'vitest'
import { analyzeContour } from '../src/lib/analysis/circleAnalyzer'
import { calculateScore } from '../src/lib/analysis/scoreCalculator'
import { detectCircle, type DetectionResult } from '../src/lib/vision/circleDetector'
import { analyzeImage } from '../src/lib/pipeline'
import { cameraCorners, circleCurve, handDrawn, photograph, rng } from './helpers/render'

function scoreOf(res: DetectionResult) {
  if (!res.ok) throw new Error(`detection failed: ${res.reason}`)
  const m = analyzeContour(res.polylines, res.closed)!
  return { m, s: calculateScore(m) }
}

const A4 = { width: 1000, height: 707 }

describe('detector: synthetic photos', () => {
  it('perfect circle, frontal, paper fills the frame → ~100', () => {
    const img = photograph({ paper: { ...A4, strokes: [{ points: circleCurve(500, 353, 250), width: 4, closed: true }] }, width: 1000, height: 707, noise: 6 })
    const res = detectCircle(img)
    const { m, s } = scoreOf(res)
    expect(m.meanRadius).toBeGreaterThan(245)
    expect(m.meanRadius).toBeLessThan(255)
    expect(m.completeness).toBeGreaterThan(0.99)
    expect(m.rmsDeviationPct).toBeLessThan(0.3)
    expect(s.score).toBeGreaterThan(98)
  })

  it('resolution independent: same drawing photographed at 500, 1000 and 3000 px', () => {
    const curve = handDrawn(500, 353, 260, 11)
    const scores = [500, 1000, 3000].map((W) => {
      const k = W / 1000
      const img = photograph({
        paper: { width: Math.round(1000 * k), height: Math.round(707 * k), strokes: [{ points: curve.map((p) => ({ x: p.x * k, y: p.y * k })), width: 4 * k }] },
        width: W,
        height: Math.round(707 * k),
        noise: 4,
      })
      return scoreOf(detectCircle(img)).s.score
    })
    expect(Math.max(...scores) - Math.min(...scores)).toBeLessThan(1.5)
  })

  it('size independent: small and large circles of the same shape score alike', () => {
    const rfn = (R: number) => (t: number) => R * (1 + 0.03 * Math.cos(2 * t + 0.4) + 0.01 * Math.cos(5 * t))
    const scores = [110, 300].map((R) => {
      const img = photograph({ paper: { ...A4, strokes: [{ points: circleCurve(500, 353, R, 900, rfn(R)), width: 4, closed: true }] }, width: 1000, height: 707, noise: 4 })
      return scoreOf(detectCircle(img)).s.score
    })
    expect(Math.abs(scores[0] - scores[1])).toBeLessThan(2)
  })

  it('pen thickness does not change the result (centerline is measured)', () => {
    const curve = handDrawn(500, 353, 250, 5)
    const s = [2.5, 6, 14].map((w) => scoreOf(detectCircle(photograph({ paper: { ...A4, strokes: [{ points: curve, width: w }] }, width: 1000, height: 707, noise: 4 }))).s.score)
    expect(Math.max(...s) - Math.min(...s)).toBeLessThan(2)
  })

  it('hand-drawn circles: detected score matches the ground-truth contour', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const amount of [0.5, 1.5, 3]) {
        const curve = handDrawn(500, 353, 250, seed, amount)
        const truth = calculateScore(analyzeContour([curve], [false])!).score
        const img = photograph({ paper: { ...A4, strokes: [{ points: curve, width: 4 }] }, width: 1000, height: 707, noise: 8, seed })
        const got = scoreOf(detectCircle(img)).s.score
        expect(Math.abs(got - truth), `seed ${seed} amount ${amount}: truth ${truth}, got ${got}`).toBeLessThan(3)
      }
    }
  })

  it('ellipses are measured as ellipses', () => {
    for (const ratio of [0.95, 0.85, 0.7]) {
      const pts = Array.from({ length: 900 }, (_, i) => {
        const t = (i / 900) * Math.PI * 2
        return { x: 500 + 260 * Math.cos(t), y: 353 + 260 * ratio * Math.sin(t) }
      })
      const { m } = scoreOf(detectCircle(photograph({ paper: { ...A4, strokes: [{ points: pts, width: 4, closed: true }] }, width: 1000, height: 707, noise: 4 })))
      expect(m.ellipticityPct).toBeGreaterThan(100 * (1 - ratio) - 1.5)
      expect(m.ellipticityPct).toBeLessThan(100 * (1 - ratio) + 1.5)
    }
  })

  it('uneven lighting and a hard shadow do not affect the score', () => {
    const curve = circleCurve(500, 353, 250)
    const lighting = (x: number, y: number) => {
      const grad = 0.55 + 0.45 * (x / 1000)
      const shadow = x + 0.6 * y < 520 ? 0.6 : 1 // hard-edged shadow across part of the circle
      return grad * shadow
    }
    const { s } = scoreOf(detectCircle(photograph({ paper: { ...A4, strokes: [{ points: curve, width: 4, closed: true }] }, width: 1000, height: 707, noise: 6, lighting })))
    expect(s.score).toBeGreaterThan(95)
  })

  it('perspective: tilted photos of a perfect circle are corrected when the sheet is visible', () => {
    const paper = { ...A4, strokes: [{ points: circleCurve(500, 353, 200), width: 4, closed: true }] }
    const W = 1280,
      H = 960
    const views = [
      // Focal lengths of 0.55–0.75 × the image diagonal (1600 px), typical of phone cameras.
      { f: 1150, dist: 1500, tiltX: 30, tiltY: 15, roll: 8 },
      { f: 900, dist: 1300, tiltX: -25, tiltY: -20, roll: -5 },
      { f: 960, dist: 1300, tiltX: 35, tiltY: 0, roll: 0 }, // pure forward tilt (degenerate case)
      { f: 1000, dist: 1400, tiltX: 0, tiltY: 30, roll: 90 }, // sheet turned, sideways tilt
    ]
    for (const v of views) {
      const img = photograph({ paper, width: W, height: H, corners: cameraCorners(1000, 707, W, H, v), noise: 6 })
      const corrected = detectCircle(img)
      expect(corrected.ok && corrected.perspectiveCorrected, JSON.stringify(v)).toBe(true)
      const { m, s } = scoreOf(corrected)
      const raw = scoreOf(detectCircle(img, { perspective: false })).s.score
      expect(m.ellipticityPct, JSON.stringify(v)).toBeLessThan(2.5)
      expect(s.score, JSON.stringify(v)).toBeGreaterThan(90)
      expect(raw).toBeLessThan(s.score - 10)
    }
  })

  it('ignores ruled lines and handwriting next to the circle', () => {
    const curve = handDrawn(520, 370, 230, 8)
    const strokes = [{ points: curve, width: 4 }]
    for (let y = 60; y < 707; y += 45)
      strokes.push({
        points: [
          { x: 0, y },
          { x: 1000, y },
        ],
        width: 1.5,
        darkness: 0.35,
      } as never)
    const rand = rng(4)
    for (let k = 0; k < 8; k++) {
      // scribbly "words" in the top-left corner
      const x0 = 30 + k * 28,
        y0 = 40
      strokes.push({ points: Array.from({ length: 20 }, (_, i) => ({ x: x0 + i, y: y0 + Math.sin(i * 0.9 + k) * 8 + rand() * 3 })), width: 2.5 })
    }
    const truth = calculateScore(analyzeContour([curve], [false])!).score
    const got = scoreOf(detectCircle(photograph({ paper: { ...A4, strokes }, width: 1000, height: 707, noise: 6 }))).s.score
    expect(Math.abs(got - truth)).toBeLessThan(4)
  })

  it('picks the circle, not other clutter, and warns when there are several circles', () => {
    const strokes = [
      { points: circleCurve(380, 360, 250), width: 4, closed: true },
      { points: circleCurve(860, 120, 70), width: 3, closed: true },
    ]
    const res = detectCircle(photograph({ paper: { ...A4, strokes }, width: 1000, height: 707, noise: 4 }))
    const { m } = scoreOf(res)
    expect(m.meanRadius).toBeGreaterThan(240)
    expect(res.ok && res.warnings.some((w) => w.includes('More than one circle'))).toBe(true)
  })

  it('a broken (dashed-gap) stroke is still traced around the whole circle', () => {
    const strokes = [0, 1, 2, 3].map((q) => ({ points: circleCurve(500, 353, 250, 200, undefined, (q * Math.PI) / 2 + 0.05, ((q + 1) * Math.PI) / 2 - 0.05), width: 4 }))
    const { m } = scoreOf(detectCircle(photograph({ paper: { ...A4, strokes }, width: 1000, height: 707, noise: 4 })))
    expect(m.completeness).toBeGreaterThan(0.9)
    expect(m.completeness).toBeLessThan(0.99)
  })

  it('incomplete circles are penalised or refused, never scored highly', () => {
    const arc270 = detectCircle(
      photograph({ paper: { ...A4, strokes: [{ points: circleCurve(500, 353, 250, 540, undefined, 0, Math.PI * 1.5), width: 4 }] }, width: 1000, height: 707, noise: 4 }),
    )
    if (arc270.ok) expect(scoreOf(arc270).s.score).toBeLessThan(25)
    const arc150 = detectCircle(
      photograph({ paper: { ...A4, strokes: [{ points: circleCurve(500, 353, 250, 300, undefined, 0, (Math.PI * 150) / 180), width: 4 }] }, width: 1000, height: 707, noise: 4 }),
    )
    expect(arc150.ok).toBe(false)
  })

  it('refuses images without a circle', () => {
    const blank = detectCircle(photograph({ paper: { ...A4, strokes: [] }, width: 1000, height: 707, noise: 6 }))
    expect(blank.ok).toBe(false)
    const lines = detectCircle(
      photograph({
        paper: {
          ...A4,
          strokes: [
            {
              points: [
                { x: 100, y: 100 },
                { x: 900, y: 600 },
              ],
              width: 4,
            },
            {
              points: [
                { x: 100, y: 600 },
                { x: 800, y: 120 },
              ],
              width: 4,
            },
            {
              points: [
                { x: 150, y: 350 },
                { x: 900, y: 350 },
              ],
              width: 4,
            },
          ],
        },
        width: 1000,
        height: 707,
        noise: 6,
      }),
    )
    expect(lines.ok).toBe(false)
    // A triangle is not a circle
    const tri = [0, 1, 2].map((k) => ({ x: 500 + 280 * Math.cos((k * 2 * Math.PI) / 3 - Math.PI / 2), y: 380 + 280 * Math.sin((k * 2 * Math.PI) / 3 - Math.PI / 2) }))
    const triRes = detectCircle(photograph({ paper: { ...A4, strokes: [{ points: tri, width: 4, closed: true }] }, width: 1000, height: 707, noise: 6 }))
    if (triRes.ok) expect(scoreOf(triRes).s.score).toBeLessThan(15)
  })

  it('a square scores poorly and its corners are found', () => {
    const sq = [
      { x: 300, y: 150 },
      { x: 700, y: 150 },
      { x: 700, y: 550 },
      { x: 300, y: 550 },
    ]
    const res = detectCircle(photograph({ paper: { ...A4, strokes: [{ points: sq, width: 4, closed: true }] }, width: 1000, height: 707, noise: 4 }))
    if (res.ok) {
      const { m, s } = scoreOf(res)
      expect(s.score).toBeLessThan(40)
      expect(m.corners.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('manual hint guides detection to the chosen circle', () => {
    const strokes = [
      { points: circleCurve(300, 353, 200), width: 4, closed: true },
      { points: circleCurve(780, 353, 180, 720, (t) => 180 * (1 + 0.05 * Math.cos(3 * t))), width: 4, closed: true },
    ]
    const img = photograph({ paper: { ...A4, strokes }, width: 1000, height: 707, noise: 4 })
    const res = detectCircle(img, { hint: { cx: 780, cy: 353, r: 170 } })
    const { m } = scoreOf(res)
    expect(Math.abs(m.center.x - 780)).toBeLessThan(5)
    expect(m.rmsDeviationPct).toBeGreaterThan(2.5)
  })

  it('is deterministic for the same image', () => {
    const img = photograph({ paper: { ...A4, strokes: [{ points: handDrawn(500, 353, 250, 9), width: 4 }] }, width: 1000, height: 707, noise: 8 })
    expect(scoreOf(detectCircle(img)).s.score).toBe(scoreOf(detectCircle(img)).s.score)
  })

  it('analyzeImage pipeline returns measurements, score and overlay data', () => {
    const img = photograph({ paper: { ...A4, strokes: [{ points: handDrawn(500, 353, 250, 3), width: 4 }] }, width: 1000, height: 707, noise: 6 })
    const r = analyzeImage(img)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.measurements.sampleCount).toBe(720)
      expect(r.score.score).toBeGreaterThan(0)
      expect(r.score.score).toBeLessThanOrEqual(100)
    }
  })
})
