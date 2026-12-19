import { describe, expect, it } from 'vitest'
import { analyzeContour } from '../src/lib/analysis/circleAnalyzer'
import { detectCircle, type DetectionResult } from '../src/lib/vision/circleDetector'
import { groupContours } from '../src/lib/vision/contourGrouping'
import type { BinaryImage } from '../src/lib/vision/imageOps'
import { multiStrokeCircle } from './helpers/multiStroke'
import { photograph, rng } from './helpers/render'
import { frontalCorners, markerStroke, photographWhiteboard } from './helpers/whiteboard'

function measured(res: DetectionResult) {
  if (!res.ok) throw new Error(`detection failed: ${res.reason}`)
  return analyzeContour(res.polylines, res.closed)!
}

/** Handwriting-like loops, as clutter. */
function scribbles(x0: number, y0: number, n: number, seed: number) {
  const rand = rng(seed)
  return Array.from({ length: n }, (_, k) =>
    markerStroke(
      Array.from({ length: 40 }, (_, i) => {
        const t = (i / 40) * Math.PI * 4
        return { x: x0 + k * 56 + i + Math.cos(t) * 10, y: y0 + Math.sin(t) * 18 + (rand() - 0.5) * 2 }
      }),
      5,
      seed + k,
    ),
  )
}

describe('detector: circles drawn with several strokes', () => {
  it('links many short, separate strokes on a whiteboard into one circle', () => {
    for (const seed of [1, 2, 3]) {
      const strokes = multiStrokeCircle(600, 450, 300, seed * 7 + 30, { strokes: 30, gapDeg: 5, overlapDeg: 0, offset: 0.03, flick: 0 })
      const img = photographWhiteboard({
        boardWidth: 1200,
        boardHeight: 900,
        strokes: [...strokes.map((p, i) => markerStroke(p, 8, i)), ...scribbles(60, 80, 8, seed), ...scribbles(700, 830, 8, seed + 3)],
        width: 1200,
        height: 900,
        corners: frontalCorners(1200, 900, 1, 0, 0),
        noise: 8,
        seed,
      })
      const m = measured(detectCircle(img))
      // Photo 1200 px → working size 1000 px, so r = 300 → 250.
      expect(Math.abs(m.meanRadius - 250), `seed ${seed}`).toBeLessThan(6)
      expect(Math.hypot(m.center.x - 500, m.center.y - 375), `seed ${seed}`).toBeLessThan(6)
      expect(m.completeness, `seed ${seed}`).toBeGreaterThan(0.75)
    }
  })

  it('links separate strokes on paper, with gaps and per-stroke offsets', () => {
    for (const seed of [4, 5]) {
      const strokes = multiStrokeCircle(500, 353, 300, seed, { strokes: 36, gapDeg: 4, overlapDeg: 0, offset: 0.04, flick: 0.03 })
      const img = photograph({ paper: { width: 1000, height: 707, strokes: strokes.map((points) => ({ points, width: 4 })) }, width: 1000, height: 707, noise: 6, seed })
      const m = measured(detectCircle(img))
      expect(Math.abs(m.meanRadius - 300), `seed ${seed}`).toBeLessThan(8)
      expect(m.completeness, `seed ${seed}`).toBeGreaterThan(0.7)
    }
  })

  it('handles overlapping strokes with flicks at their ends', () => {
    for (const seed of [1, 2, 3]) {
      const strokes = multiStrokeCircle(600, 450, 220, seed * 7 + 8, { strokes: 8, gapDeg: 8, overlapDeg: 25, offset: 0.05, flick: 0.08 })
      const img = photographWhiteboard({
        boardWidth: 1200,
        boardHeight: 900,
        strokes: strokes.map((p, i) => markerStroke(p, 8, i)),
        width: 1200,
        height: 900,
        corners: frontalCorners(1200, 900, 1, 0, 0),
        noise: 8,
        seed,
      })
      const res = detectCircle(img)
      const m = measured(res)
      expect(Math.abs(m.meanRadius - 220 * (1000 / 1200)), `seed ${seed}`).toBeLessThan(0.05 * 183)
      expect(m.completeness).toBeGreaterThan(0.95)
    }
  })

  it('groupContours proposes the circle from its arcs and ignores straight lines', () => {
    const W = 400,
      H = 400
    const data = new Uint8Array(W * H)
    const dot = (x: number, y: number) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) data[(Math.round(y) + dy) * W + Math.round(x) + dx] = 1
    }
    // 12 arcs of 22° with 8° gaps, plus two straight lines.
    for (let k = 0; k < 12; k++) for (let a = 0; a <= 22; a += 0.5) dot(200 + 150 * Math.cos(((k * 30 + a) * Math.PI) / 180), 200 + 150 * Math.sin(((k * 30 + a) * Math.PI) / 180))
    for (let x = 20; x < 380; x++) dot(x, 15)
    for (let y = 30; y < 380; y++) dot(385, y)
    const ink: BinaryImage = { width: W, height: H, data }
    const groups = groupContours(ink, 20, 300)
    expect(groups.length).toBeGreaterThan(0)
    const g = groups[0]
    expect(Math.hypot(g.circle.cx - 200, g.circle.cy - 200)).toBeLessThan(3)
    expect(Math.abs(g.circle.r - 150)).toBeLessThan(3)
    expect(g.strokes).toBe(12)
    expect(g.coverage).toBeGreaterThan(0.7)
  })
})
