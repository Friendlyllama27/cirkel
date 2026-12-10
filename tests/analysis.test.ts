import { describe, expect, it } from 'vitest'
import { fitCircleAlgebraic, fitCircleGeometric, momentEllipse, type Point } from '../src/lib/analysis/geometry'
import { analyzeContour } from '../src/lib/analysis/circleAnalyzer'
import { calculateScore, completenessFactor, effectiveDeviation, ratingFor, shapeScore } from '../src/lib/analysis/scoreCalculator'

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function circlePts(cx: number, cy: number, r: number, n = 400, from = 0, to = Math.PI * 2, rfn?: (t: number) => number): Point[] {
  const pts: Point[] = []
  for (let i = 0; i < n; i++) {
    const t = from + ((to - from) * i) / n
    const rr = rfn ? rfn(t) : r
    pts.push({ x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t) })
  }
  return pts
}

function ellipsePts(cx: number, cy: number, a: number, b: number, rot = 0, n = 600): Point[] {
  const pts: Point[] = []
  for (let i = 0; i < n; i++) {
    const t = (Math.PI * 2 * i) / n
    const x = a * Math.cos(t)
    const y = b * Math.sin(t)
    pts.push({ x: cx + x * Math.cos(rot) - y * Math.sin(rot), y: cy + x * Math.sin(rot) + y * Math.cos(rot) })
  }
  return pts
}

describe('circle fitting', () => {
  it('recovers an exact circle', () => {
    const pts = circlePts(120.5, -40.25, 77.7)
    for (const f of [fitCircleAlgebraic(pts)!, fitCircleGeometric(pts)!]) {
      expect(f.cx).toBeCloseTo(120.5, 6)
      expect(f.cy).toBeCloseTo(-40.25, 6)
      expect(f.r).toBeCloseTo(77.7, 6)
    }
  })

  it('geometric fit is unbiased on a short noisy arc where the algebraic fit is not', () => {
    const rand = rng(7)
    const pts = circlePts(0, 0, 100, 200, 0, Math.PI / 2).map((p) => ({ x: p.x + (rand() - 0.5) * 2, y: p.y + (rand() - 0.5) * 2 }))
    const g = fitCircleGeometric(pts)!
    expect(Math.abs(g.r - 100)).toBeLessThan(2)
  })

  it('moment ellipse returns exact axes for an ellipse', () => {
    const e = momentEllipse(ellipsePts(10, 20, 100, 60, 0.4, 4000))!
    expect(e.a).toBeCloseTo(100, 1)
    expect(e.b).toBeCloseTo(60, 1)
    expect(e.cx).toBeCloseTo(10, 3)
    expect(((e.angle % Math.PI) + Math.PI) % Math.PI).toBeCloseTo(0.4, 3)
  })
})

describe('analyzeContour', () => {
  it('a perfect circle has ~zero deviation and scores 100', () => {
    const m = analyzeContour([circlePts(300, 200, 150, 720)], [true])!
    expect(m.sampleCount).toBeGreaterThanOrEqual(360)
    expect(m.meanRadius).toBeCloseTo(150, 0)
    expect(m.rmsDeviationPct).toBeLessThan(0.01)
    expect(m.maxDeviationPct).toBeLessThan(0.02)
    expect(m.circularity).toBeGreaterThan(0.9999)
    expect(m.ellipticityPct).toBeLessThan(0.01)
    expect(m.completeness).toBe(1)
    expect(m.corners).toHaveLength(0)
    const s = calculateScore(m)
    expect(s.score).toBe(100)
    expect(s.rating).toBe('Excellent')
  })

  it('is scale independent: same shape at different sizes gives the same score', () => {
    const shape = (R: number) => (t: number) => R * (1 + 0.03 * Math.cos(3 * t) + 0.01 * Math.sin(5 * t))
    const scores = [30, 100, 400, 2000].map((R) => {
      const m = analyzeContour([circlePts(0, 0, R, 900, 0, Math.PI * 2, shape(R))], [true])!
      return calculateScore(m).score
    })
    for (const s of scores) expect(Math.abs(s - scores[0])).toBeLessThan(0.2)
  })

  it('is translation and rotation independent', () => {
    const rfn = (t: number) => 100 * (1 + 0.02 * Math.cos(4 * t))
    const a = calculateScore(analyzeContour([circlePts(0, 0, 100, 720, 0, Math.PI * 2, rfn)], [true])!).score
    const b = calculateScore(analyzeContour([circlePts(5000, -321, 100, 720, 1.1, 1.1 + Math.PI * 2, (t) => rfn(t - 1.1))], [true])!).score
    expect(Math.abs(a - b)).toBeLessThan(0.2)
  })

  it('does not depend on contour sampling density (resolution)', () => {
    const rfn = (t: number) => 100 * (1 + 0.025 * Math.sin(2 * t + 0.3) + 0.01 * Math.cos(7 * t))
    const s1 = calculateScore(analyzeContour([circlePts(0, 0, 100, 120, 0, Math.PI * 2, rfn)], [true])!).score
    const s2 = calculateScore(analyzeContour([circlePts(0, 0, 100, 5000, 0, Math.PI * 2, rfn)], [true])!).score
    expect(Math.abs(s1 - s2)).toBeLessThan(0.5)
  })

  it('measures the RMS deviation of a known radial perturbation', () => {
    // r = R(1 + ε cos 3θ) → RMS = ε/√2, max = ε
    const eps = 0.04
    const m = analyzeContour([circlePts(0, 0, 200, 1440, 0, Math.PI * 2, (t) => 200 * (1 + eps * Math.cos(3 * t)))], [true])!
    expect(m.rmsDeviationPct).toBeCloseTo((100 * eps) / Math.SQRT2, 1)
    expect(m.maxDeviationPct).toBeCloseTo(100 * eps, 1)
    expect(m.meanAbsDeviationPct).toBeCloseTo((100 * eps * 2) / Math.PI, 1)
    expect(m.wobblePct).toBeGreaterThan(2.5)
    expect(m.roughnessPct).toBeLessThan(0.1)
  })

  it('detects ellipticity and penalises ellipses progressively', () => {
    let prev = 101
    for (const ratio of [0.98, 0.95, 0.9, 0.8, 0.6]) {
      const m = analyzeContour([ellipsePts(0, 0, 100, 100 * ratio, 0.7, 1000)], [true])!
      expect(m.ellipticityPct).toBeCloseTo(100 * (1 - ratio), 0)
      expect(m.ellipse.a).toBeCloseTo(100, -0.5)
      const s = calculateScore(m).score
      expect(s).toBeLessThan(prev)
      prev = s
    }
    const s90 = calculateScore(analyzeContour([ellipsePts(0, 0, 100, 90, 0, 1000)], [true])!).score
    expect(s90).toBeGreaterThan(30)
    expect(s90).toBeLessThan(70)
    const s60 = calculateScore(analyzeContour([ellipsePts(0, 0, 100, 60, 0, 1000)], [true])!).score
    expect(s60).toBeLessThan(15)
  })

  it('penalises incomplete circles so they cannot score highly', () => {
    const full = calculateScore(analyzeContour([circlePts(0, 0, 100, 720)], [true])!).score
    const gapSmall = analyzeContour([circlePts(0, 0, 100, 700, 0, Math.PI * 2 * 0.985)], [false])!
    const gap25 = analyzeContour([circlePts(0, 0, 100, 540, 0, Math.PI * 1.5)], [false])!
    const half = analyzeContour([circlePts(0, 0, 100, 360, 0, Math.PI)], [false])!
    expect(gapSmall.completeness).toBeGreaterThan(0.97)
    expect(calculateScore(gapSmall).score).toBeGreaterThan(99)
    expect(gap25.completeness).toBeCloseTo(0.75, 1)
    expect(gap25.largestGapDeg).toBeGreaterThan(85)
    expect(calculateScore(gap25).score).toBeLessThan(25)
    expect(calculateScore(half).score).toBeLessThan(5)
    expect(full).toBe(100)
  })

  it('detects sharp corners (e.g. a rounded square or polygon)', () => {
    const square: Point[] = []
    const side = 200
    for (let i = 0; i < 400; i++) {
      const t = i / 100
      const k = Math.floor(t)
      const f = t - k
      const c = [
        [0, 0],
        [side, 0],
        [side, side],
        [0, side],
      ]
      const a = c[k]
      const b = c[(k + 1) % 4]
      square.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f })
    }
    const m = analyzeContour([square], [true])!
    expect(m.corners.length).toBe(4)
    expect(calculateScore(m).score).toBeLessThan(40)
    // A hexagon is quite round in RMS terms but has 6 corners
    const hex = analyzeContour(
      [
        circlePts(0, 0, 100, 6).flatMap((p, i, arr) => {
          const q = arr[(i + 1) % arr.length]
          return Array.from({ length: 50 }, (_, j) => ({ x: p.x + ((q.x - p.x) * j) / 50, y: p.y + ((q.y - p.y) * j) / 50 }))
        }),
      ],
      [true],
    )!
    expect(hex.corners.length).toBe(6)
  })

  it('jittery (shaky) lines score lower than smooth ones with similar low-order shape', () => {
    const rand = rng(3)
    const smooth = analyzeContour([circlePts(0, 0, 200, 1440, 0, Math.PI * 2, (t) => 200 * (1 + 0.01 * Math.cos(3 * t)))], [true])!
    const shaky = analyzeContour([circlePts(0, 0, 200, 1440, 0, Math.PI * 2, (t) => 200 * (1 + 0.01 * Math.cos(3 * t)) + (rand() - 0.5) * 8)], [true])!
    expect(shaky.roughnessPct).toBeGreaterThan(smooth.roughnessPct)
    expect(calculateScore(shaky).score).toBeLessThan(calculateScore(smooth).score)
  })

  it('handles overlapping stroke ends (the pen crossing its start)', () => {
    const pts = circlePts(0, 0, 100, 760, 0, Math.PI * 2 * 1.06, (t) => 100 + (t > Math.PI * 2 ? 2 : 0))
    const m = analyzeContour([pts], [false])!
    expect(m.completeness).toBe(1)
    expect(m.rmsDeviationPct).toBeLessThan(1)
  })

  it('is deterministic', () => {
    const rfn = (t: number) => 100 * (1 + 0.02 * Math.cos(2 * t) + 0.015 * Math.sin(5 * t))
    const a = analyzeContour([circlePts(0, 0, 100, 720, 0, Math.PI * 2, rfn)], [true])!
    const b = analyzeContour([circlePts(0, 0, 100, 720, 0, Math.PI * 2, rfn)], [true])!
    expect(calculateScore(a)).toEqual(calculateScore(b))
  })
})

describe('score function', () => {
  it('is 100 at zero deviation and monotonically decreasing', () => {
    expect(shapeScore(0)).toBe(100)
    let prev = 100
    for (let d = 0.1; d < 30; d += 0.1) {
      const s = shapeScore(d)
      expect(s).toBeLessThan(prev)
      expect(s).toBeGreaterThan(0)
      prev = s
    }
  })

  it('matches documented calibration points', () => {
    expect(shapeScore(4)).toBeCloseTo(50, 6)
    expect(shapeScore(1)).toBeCloseTo(94.1, 1)
    expect(shapeScore(2)).toBeCloseTo(80, 6)
  })

  it('combines independent errors in quadrature', () => {
    expect(effectiveDeviation(3, 0, 0)).toBeCloseTo(3)
    expect(effectiveDeviation(3, 4 * 2 * Math.SQRT2, 0)).toBeCloseTo(5)
    expect(effectiveDeviation(0, 0, 2)).toBeCloseTo(2)
  })

  it('completeness factor tolerates a small closing gap only', () => {
    expect(completenessFactor(1)).toBe(1)
    expect(completenessFactor(0.985)).toBe(1)
    expect(completenessFactor(0.83)).toBeCloseTo(Math.exp(-1), 6)
  })

  it('ratings follow thresholds', () => {
    expect(ratingFor(95)).toBe('Excellent')
    expect(ratingFor(80)).toBe('Great')
    expect(ratingFor(65)).toBe('Good')
    expect(ratingFor(45)).toBe('Average')
    expect(ratingFor(10)).toBe('Poor')
  })

  it('penalty breakdown adds up to the points lost', () => {
    const b = calculateScore({ rmsDeviationPct: 2.5, ellipticityPct: 4, roughnessPct: 0.8, completeness: 0.9 })
    const lost = b.penalties.reduce((a, p) => a + p.points, 0)
    expect(Math.abs(lost - (100 - b.score))).toBeLessThan(0.3)
  })
})
