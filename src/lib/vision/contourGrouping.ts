/**
 * Contour grouping — circle hypotheses for circles drawn with several pen
 * strokes.
 *
 * Many people draw a circle in several strokes: short arcs with small gaps
 * between them, or arcs that overlap. Each stroke is then its own ink
 * component, and a circle fitted to one short arc says little about the whole
 * circle (a 15° arc fits almost any radius). Here the *contours* (outlines) of
 * the ink components are linked instead:
 *
 *  1. Extract the contour of every ink component (boundary pixels).
 *  2. Link neighbouring contours (closer than a pen-lift gap) into short
 *     chains of up to three strokes and fit a circle to each chain. Three
 *     neighbouring arcs pin down the curvature far better than one.
 *  3. Grow each chain's circle: add every other contour that lies along it,
 *     refit, and repeat until nothing changes.
 *  4. Keep groups that cover enough of the circle with two or more strokes.
 *
 * The groups only propose circles. The ray trace in the detector then
 * measures the real stroke around each proposal, exactly as for a circle
 * drawn in one go.
 */
import { type Circle, type Point, TAU, fitCircleAlgebraic, fitCircleGeometric } from '../analysis/geometry'
import { type BinaryImage, type Component, components } from './imageOps'

interface Contour {
  pts: Point[]
  cx: number
  cy: number
  /** Radius of the contour's bounding circle around (cx, cy). */
  extent: number
}

const MAX_CONTOURS = 80
const MAX_POINTS = 160

/** Boundary pixels of a component (ink with a background 4-neighbour), evenly subsampled. */
function contourOf(ink: BinaryImage, comp: Component): Contour {
  const { width: w, height: h, data } = ink
  const all: Point[] = []
  for (const p of comp.pixels) {
    const x = p % w,
      y = (p - x) / w
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !data[p - 1] || !data[p + 1] || !data[p - w] || !data[p + w]) all.push({ x, y })
  }
  const stride = Math.max(1, Math.ceil(all.length / MAX_POINTS))
  const pts = stride === 1 ? all : all.filter((_, i) => i % stride === 0)
  let cx = 0,
    cy = 0
  for (const q of pts) {
    cx += q.x
    cy += q.y
  }
  cx /= pts.length
  cy /= pts.length
  let extent = 0
  for (const q of pts) extent = Math.max(extent, Math.hypot(q.x - cx, q.y - cy))
  return { pts, cx, cy, extent }
}

/** Smallest distance between two contours (on their subsampled points). */
function contourDistance(a: Contour, b: Contour): number {
  let best = Infinity
  for (const p of a.pts)
    for (const q of b.pts) {
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2
      if (d < best) best = d
    }
  return Math.sqrt(best)
}

/** Fraction of a contour's points within `tol` of the circle. */
function onCircle(c: Contour, circle: Circle, tol: number): number {
  // Quick reject: the whole contour is far from the ring.
  const dc = Math.hypot(c.cx - circle.cx, c.cy - circle.cy)
  if (dc + c.extent < circle.r - tol || dc - c.extent > circle.r + tol) return 0
  let n = 0
  for (const p of c.pts) if (Math.abs(Math.hypot(p.x - circle.cx, p.y - circle.cy) - circle.r) <= tol) n++
  return n / c.pts.length
}

/** Share of 72 angular bins (5° each) that contain points of the group. */
function angularCoverage(pts: Point[], circle: Circle): number {
  const bins = new Uint8Array(72)
  for (const p of pts) bins[Math.floor(((Math.atan2(p.y - circle.cy, p.x - circle.cx) + Math.PI) / TAU) * 72) % 72] = 1
  let n = 0
  for (const v of bins) n += v
  return n / 72
}

function rmsResidual(pts: Point[], c: Circle): number {
  let s = 0
  for (const p of pts) s += (Math.hypot(p.x - c.cx, p.y - c.cy) - c.r) ** 2
  return Math.sqrt(s / pts.length)
}

export interface GroupedCircle {
  circle: Circle
  /** Number of contours (pen strokes) in the group. */
  strokes: number
  /** Angular coverage of the group's contours, 0..1. */
  coverage: number
}

/**
 * Propose circles made of several ink components. `minR`/`maxR` bound the
 * radius; returned circles are distinct and sorted by coverage.
 */
export function groupContours(ink: BinaryImage, minR: number, maxR: number, maxResults = 6): GroupedCircle[] {
  const W = ink.width,
    H = ink.height
  const minDim = Math.min(W, H)
  const { comps } = components(ink, Math.max(6, Math.round(minDim * 0.006)))
  // Strokes, not specks or huge blobs; the largest first.
  const usable = comps.filter((c) => Math.max(c.maxX - c.minX, c.maxY - c.minY) >= 4 && Math.max(c.maxX - c.minX, c.maxY - c.minY) <= 2 * maxR)
  usable.sort((a, b) => b.area - a.area)
  const contours = usable.slice(0, MAX_CONTOURS).map((c) => contourOf(ink, c))
  const n = contours.length
  if (n < 2) return []

  // ── 2. Neighbour links and seed chains ──────────────────────────────
  const gapMax = Math.max(12, minDim * 0.08)
  const nbrs: number[][] = contours.map(() => [])
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = contours[i],
        b = contours[j]
      if (Math.hypot(a.cx - b.cx, a.cy - b.cy) - a.extent - b.extent > gapMax) continue
      if (contourDistance(a, b) <= gapMax) {
        nbrs[i].push(j)
        nbrs[j].push(i)
      }
    }
  const seeds: number[][] = []
  for (let i = 0; i < n; i++) {
    const ns = nbrs[i]
    for (let a = 0; a < ns.length; a++) {
      seeds.push([i, ns[a]])
      for (let b = a + 1; b < ns.length; b++) seeds.push([ns[a], i, ns[b]])
    }
  }

  const results: GroupedCircle[] = []
  const tried: Circle[] = []
  const similar = (p: Circle, q: Circle) => Math.hypot(p.cx - q.cx, p.cy - q.cy) < 0.08 * q.r && Math.abs(p.r - q.r) < 0.08 * q.r

  for (const seed of seeds) {
    const pts = seed.flatMap((k) => contours[k].pts)
    let circle = fitCircleAlgebraic(pts)
    if (!circle || !(circle.r >= minR && circle.r <= maxR)) continue
    // The chain itself must be a smooth arc of that circle.
    if (rmsResidual(pts, circle) > Math.max(3, 0.04 * circle.r)) continue
    if (tried.some((t) => similar(circle as Circle, t))) continue
    tried.push(circle)

    // ── 3. Grow ─────────────────────────────────────────────────────────
    let members = new Set(seed)
    for (let iter = 0; iter < 6; iter++) {
      const tol = Math.max(4, 0.06 * circle.r)
      const next = new Set<number>()
      for (let k = 0; k < n; k++) if (onCircle(contours[k], circle, tol) >= 0.7) next.add(k)
      if (next.size < 2) break
      const groupPts = [...next].flatMap((k) => contours[k].pts)
      const refit = fitCircleGeometric(groupPts, circle)
      if (!refit || !(refit.r >= minR && refit.r <= maxR)) break
      const same = next.size === members.size && [...next].every((k) => members.has(k))
      circle = refit
      members = next
      if (same) break
    }
    if (members.size < 2) continue
    if (!(circle.cx > 0 && circle.cy > 0 && circle.cx < W && circle.cy < H)) continue
    const groupPts = [...members].flatMap((k) => contours[k].pts)
    const coverage = angularCoverage(groupPts, circle)
    if (coverage < 0.4) continue
    tried.push(circle)
    const dup = results.findIndex((r) => similar(r.circle, circle as Circle))
    const g = { circle, strokes: members.size, coverage }
    if (dup >= 0) {
      if (coverage > results[dup].coverage) results[dup] = g
    } else results.push(g)
  }
  results.sort((a, b) => b.coverage - a.coverage)
  return results.slice(0, maxResults)
}
