/**
 * Circles drawn the way many people sketch: several separate pen strokes
 * (arcs) that together make the circle. Neighbouring strokes may leave small
 * gaps, overlap, start a little inside or outside the previous one, and end
 * with a small flick.
 */
import type { Point } from '../../src/lib/analysis/geometry'
import { rng } from './render'

export interface MultiStrokeOptions {
  /** Number of strokes around the circle. */
  strokes: number
  /** Largest gap (+) or overlap (−) between strokes, in degrees. */
  gapDeg?: number
  overlapDeg?: number
  /** Per-stroke radius offset, as a fraction of r (each stroke is drawn on its own). */
  offset?: number
  /** Length of the flick at the end of a stroke, as a fraction of r. */
  flick?: number
}

export function multiStrokeCircle(cx: number, cy: number, r: number, seed: number, opts: MultiStrokeOptions): Point[][] {
  const rand = rng(seed)
  const n = opts.strokes
  const gap = ((opts.gapDeg ?? 6) * Math.PI) / 180
  const overlap = ((opts.overlapDeg ?? 10) * Math.PI) / 180
  const offset = opts.offset ?? 0.02
  const flick = opts.flick ?? 0.04
  const start0 = rand() * Math.PI * 2
  const out: Point[][] = []
  for (let k = 0; k < n; k++) {
    const a = start0 + (k * Math.PI * 2) / n
    const b = start0 + ((k + 1) * Math.PI * 2) / n
    // Positive → gap after this stroke, negative → overlap with the next one.
    const end = overlap === 0 ? -gap * (0.5 + 0.5 * rand()) : rand() < 0.5 ? -gap * rand() : overlap * rand()
    const from = a + (rand() - 0.5) * 0.02
    const to = b + end
    const dr = (rand() - 0.5) * 2 * offset
    const tilt = (rand() - 0.5) * 2 * offset // radius drifts along the stroke
    const pts: Point[] = []
    const m = Math.max(20, Math.round(((to - from) * r) / 2))
    for (let i = 0; i <= m; i++) {
      const s = i / m
      const t = from + (to - from) * s
      const rr = r * (1 + dr + tilt * (s - 0.5) + 0.006 * Math.sin(7 * t + seed))
      pts.push({ x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t) })
    }
    // Flick: the pen leaves the board in a short, straight-ish tail.
    if (flick > 0) {
      const last = pts[pts.length - 1],
        prev = pts[pts.length - 4]
      const dx = last.x - prev.x,
        dy = last.y - prev.y
      const len = Math.hypot(dx, dy) || 1
      const turn = (rand() - 0.5) * 0.8
      const ux = (dx / len) * Math.cos(turn) - (dy / len) * Math.sin(turn)
      const uy = (dx / len) * Math.sin(turn) + (dy / len) * Math.cos(turn)
      const fl = flick * r * (0.5 + rand())
      for (let i = 1; i <= 6; i++) pts.push({ x: last.x + (ux * fl * i) / 6, y: last.y + (uy * fl * i) / 6 })
    }
    out.push(pts)
  }
  return out
}
