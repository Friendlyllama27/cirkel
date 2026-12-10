/**
 * CircleAnalyzer — turns a detected contour into geometric measurements.
 *
 * Input: one or more ordered polylines that trace the drawn circle (image
 * coordinates). Gaps in the drawing are represented by separate polylines.
 *
 * Steps (mirrors the scoring specification):
 *  1. Optimal center: geometric least-squares circle fit of the contour points.
 *  2. Radii: for N (default 720) evenly spaced angles, cast a ray from the
 *     center and intersect it with the contour polyline (linear interpolation
 *     between contour points) → r(θ).
 *  3. Mean radius R.
 *  4. Radial deviations: mean absolute, RMS, max, standard deviation (all % of R).
 *  5. Extra metrics: circularity, ellipticity, center stability, completeness,
 *     harmonic decomposition, roughness and sharp corners.
 */
import {
  type Circle,
  type Point,
  TAU,
  evalHarmonics,
  fitCircleGeometric,
  fitHarmonics,
  momentEllipse,
  normAngle,
  polygonArea,
  polygonPerimeter,
} from './geometry'

export interface RadialSample {
  /** Angle in radians, 0 = +x axis, increasing towards +y (clockwise on screen). */
  theta: number
  /** Measured radius, or null if the contour has no point at this angle (gap). */
  r: number | null
  /** Signed deviation (r − R) / R in percent, null for gaps. */
  deviationPct: number | null
}

export interface Corner {
  theta: number
  /** Excess turning angle compared with an ideal circle, in degrees. */
  sharpnessDeg: number
}

export interface CircleMeasurements {
  center: Point
  /** Mean radius R in pixels of the analysed image. */
  meanRadius: number
  /** Number of angular positions sampled. */
  sampleCount: number
  validSampleCount: number
  samples: RadialSample[]

  meanAbsDeviationPct: number
  rmsDeviationPct: number
  maxDeviationPct: number
  stdDeviationPct: number

  /** 4πA / P², 1 for a perfect circle. */
  circularity: number
  /** 100 · (a − b) / a of the second-moment ellipse. */
  ellipticityPct: number
  ellipse: { a: number; b: number; angle: number }
  /** RMS spread of centers fitted to half-arcs, % of R. 0 = perfectly stable. */
  centerStabilityPct: number
  /** Fraction (0..1) of angles where the contour exists. */
  completeness: number
  /** Largest missing arc in degrees. */
  largestGapDeg: number

  /** RMS of harmonics 3..8 ("lobes", slow wobble), % of R. */
  wobblePct: number
  /** RMS of everything above harmonic 8 (jaggedness, tremor), % of R. */
  roughnessPct: number
  corners: Corner[]
}

export interface AnalyzeOptions {
  samples?: number
}

const HARMONICS = 8

/** Intersect a ray (origin o, direction u) with segment pq. Returns distance t or null. */
function raySegment(ox: number, oy: number, ux: number, uy: number, p: Point, q: Point): number | null {
  const ex = q.x - p.x
  const ey = q.y - p.y
  const den = ux * ey - uy * ex
  if (Math.abs(den) < 1e-12) return null
  const wx = p.x - ox
  const wy = p.y - oy
  const t = (wx * ey - wy * ex) / den
  const s = (wx * uy - wy * ux) / den
  if (t <= 0 || s < 0 || s > 1) return null
  return t
}

/**
 * Radial profile r(θ) of polylines around a given center, interpolated
 * linearly between contour points. When a ray hits the contour more than
 * once (e.g. overlapping start/end strokes) the hit closest to `preferR` is used.
 */
export function radialProfile(polylines: Point[][], closed: boolean[], center: Point, n: number, preferR: number): (number | null)[] {
  // Pre-compute segments with their angular extents for fast lookup.
  type Seg = { p: Point; q: Point; a0: number; span: number }
  const segs: Seg[] = []
  polylines.forEach((pl, idx) => {
    const m = pl.length
    const count = closed[idx] ? m : m - 1
    for (let i = 0; i < count; i++) {
      const p = pl[i]
      const q = pl[(i + 1) % m]
      const ap = Math.atan2(p.y - center.y, p.x - center.x)
      const aq = Math.atan2(q.y - center.y, q.x - center.x)
      let d = aq - ap
      if (d > Math.PI) d -= TAU
      if (d < -Math.PI) d += TAU
      const a0 = normAngle(d >= 0 ? ap : aq)
      segs.push({ p, q, a0, span: Math.abs(d) })
    }
  })
  // Bucket segments by angle to avoid O(N·M).
  const buckets: Seg[][] = Array.from({ length: n }, () => [])
  const step = TAU / n
  for (const s of segs) {
    const first = Math.floor(s.a0 / step)
    const last = Math.floor((s.a0 + s.span) / step) + 1
    for (let b = first; b <= last; b++) buckets[((b % n) + n) % n].push(s)
  }
  const out: (number | null)[] = new Array(n).fill(null)
  for (let i = 0; i < n; i++) {
    const th = i * step
    const ux = Math.cos(th)
    const uy = Math.sin(th)
    let best: number | null = null
    for (const s of buckets[i]) {
      const t = raySegment(center.x, center.y, ux, uy, s.p, s.q)
      if (t === null) continue
      if (best === null || Math.abs(t - preferR) < Math.abs(best - preferR)) best = t
    }
    out[i] = best
  }
  return out
}

function rms(values: number[]): number {
  if (!values.length) return 0
  let s = 0
  for (const v of values) s += v * v
  return Math.sqrt(s / values.length)
}

/** Fill gaps in a circular array by linear interpolation between the nearest valid neighbours. */
export function fillCircularGaps(values: (number | null)[]): number[] {
  const n = values.length
  const out = new Array<number>(n)
  const valid = values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0)
  if (!valid.length) return out.fill(0)
  for (let k = 0; k < valid.length; k++) {
    const i0 = valid[k]
    const i1 = valid[(k + 1) % valid.length]
    const v0 = values[i0] as number
    const v1 = values[i1] as number
    let gap = i1 - i0
    if (gap <= 0) gap += n
    for (let j = 0; j < gap; j++) out[(i0 + j) % n] = v0 + ((v1 - v0) * j) / gap
  }
  return out
}

function centerStability(points: Point[], thetas: number[], R: number, center: Point): number {
  // Fit circles to 8 overlapping half-arcs; a perfectly round shape gives
  // identical centers, irregular shapes give centers that wander.
  const centers: Point[] = []
  for (let k = 0; k < 8; k++) {
    const start = (k * TAU) / 8
    const sub: Point[] = []
    for (let i = 0; i < points.length; i++) {
      const d = normAngle(thetas[i] - start)
      if (d < Math.PI) sub.push(points[i])
    }
    if (sub.length < 20) continue
    const c = fitCircleGeometric(sub, { cx: center.x, cy: center.y, r: R })
    if (c) centers.push({ x: c.cx, y: c.cy })
  }
  if (centers.length < 3) return 0
  const d = centers.map((c) => Math.hypot(c.x - center.x, c.y - center.y))
  return (100 * rms(d)) / R
}

function findCorners(pts: Point[], R: number, step: number): Corner[] {
  const n = pts.length
  // Use a window that spans at least ~8 px of arc so pixel noise doesn't fake corners.
  const w = Math.max(3, Math.ceil(8 / Math.max(1e-6, R * step)))
  const expected = 2 * w * step
  const excess = new Array<number>(n)
  for (let i = 0; i < n; i++) {
    const a = pts[(i - w + n) % n]
    const b = pts[i]
    const c = pts[(i + w) % n]
    const v1x = b.x - a.x, v1y = b.y - a.y
    const v2x = c.x - b.x, v2y = c.y - b.y
    const turn = Math.abs(Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y))
    excess[i] = ((turn - expected) * 180) / Math.PI
  }
  const THRESH = 22 // degrees of extra turning that the eye reads as a "corner"
  const corners: Corner[] = []
  for (let i = 0; i < n; i++) {
    if (excess[i] < THRESH) continue
    let isMax = true
    for (let j = -w; j <= w && isMax; j++) {
      if (j !== 0 && excess[(i + j + n) % n] > excess[i]) isMax = false
      if (j < 0 && excess[(i + j + n) % n] === excess[i]) isMax = false
    }
    if (isMax) corners.push({ theta: i * step, sharpnessDeg: excess[i] })
  }
  return corners
}

export function analyzeContour(polylines: Point[][], closed: boolean[], opts: AnalyzeOptions = {}): CircleMeasurements | null {
  const N = opts.samples ?? 720
  const all = polylines.flat()
  if (all.length < 10) return null
  let fit: Circle | null = fitCircleGeometric(all)
  if (!fit) return null

  // Profile the contour; refit the center on the evenly-resampled points so
  // dense parts of the contour don't dominate, and iterate to convergence.
  let profile: (number | null)[] = []
  for (let iter = 0; iter < 4; iter++) {
    profile = radialProfile(polylines, closed, { x: fit.cx, y: fit.cy }, N, fit.r)
    const pts: Point[] = []
    profile.forEach((r, i) => {
      if (r !== null) pts.push({ x: fit!.cx + r * Math.cos((i * TAU) / N), y: fit!.cy + r * Math.sin((i * TAU) / N) })
    })
    if (pts.length < N * 0.25) return null
    const next = fitCircleGeometric(pts, fit)
    if (!next) break
    const moved = Math.hypot(next.cx - fit.cx, next.cy - fit.cy)
    fit = next
    if (moved < 1e-3) break
  }
  profile = radialProfile(polylines, closed, { x: fit.cx, y: fit.cy }, N, fit.r)

  const step = TAU / N
  const validIdx: number[] = []
  profile.forEach((r, i) => r !== null && validIdx.push(i))
  if (validIdx.length < 10) return null
  const radii = validIdx.map((i) => profile[i] as number)
  const thetas = validIdx.map((i) => i * step)
  const R = radii.reduce((a, b) => a + b, 0) / radii.length
  const devs = radii.map((r) => r - R)

  const meanAbs = (100 * devs.reduce((a, d) => a + Math.abs(d), 0)) / devs.length / R
  const rmsPct = (100 * rms(devs)) / R
  const maxPct = (100 * Math.max(...devs.map(Math.abs))) / R
  const variance = devs.reduce((a, d) => a + d * d, 0) / Math.max(1, devs.length - 1)
  const stdPct = (100 * Math.sqrt(variance)) / R

  // Completeness and largest gap.
  const completeness = validIdx.length / N
  let largestGap = 0
  for (let k = 0; k < validIdx.length; k++) {
    const a = validIdx[k]
    const b = validIdx[(k + 1) % validIdx.length]
    let g = b - a - 1
    if (g < 0) g += N
    largestGap = Math.max(largestGap, g)
  }
  const largestGapDeg = (largestGap * 360) / N

  // Closed outline used for area-based metrics (gaps bridged linearly).
  const filled = fillCircularGaps(profile)
  const outline: Point[] = filled.map((r, i) => ({ x: fit!.cx + r * Math.cos(i * step), y: fit!.cy + r * Math.sin(i * step) }))
  const area = Math.abs(polygonArea(outline))
  const perim = polygonPerimeter(outline)
  const circularity = Math.min(1, (4 * Math.PI * area) / (perim * perim))
  const me = momentEllipse(outline)
  const ellipse = me ? { a: me.a, b: me.b, angle: me.angle } : { a: R, b: R, angle: 0 }
  const ellipticityPct = me && me.a > 0 ? (100 * (me.a - me.b)) / me.a : 0

  // Harmonic decomposition of r(θ).
  const K = completeness > 0.9 ? HARMONICS : Math.max(2, Math.floor(HARMONICS * completeness))
  const coef = fitHarmonics(thetas, radii, K)
  let wobblePct = 0
  let roughnessPct = 0
  if (coef) {
    const low = thetas.map((t) => evalHarmonics(coef, t, 3, K))
    wobblePct = (100 * rms(low)) / R
    const resid = radii.map((r, i) => r - evalHarmonics(coef, thetas[i], 0, K))
    roughnessPct = (100 * rms(resid)) / R
  }

  const samples: RadialSample[] = profile.map((r, i) => ({
    theta: i * step,
    r,
    deviationPct: r === null ? null : (100 * (r - R)) / R,
  }))

  const validPts = validIdx.map((i) => ({ x: fit!.cx + (profile[i] as number) * Math.cos(i * step), y: fit!.cy + (profile[i] as number) * Math.sin(i * step) }))
  const centerStabilityPct = centerStability(validPts, thetas, R, { x: fit.cx, y: fit.cy })
  // Corners are only meaningful where the contour actually exists.
  const corners = findCorners(outline, R, step).filter((c) => profile[Math.round(c.theta / step) % N] !== null)

  return {
    center: { x: fit.cx, y: fit.cy },
    meanRadius: R,
    sampleCount: N,
    validSampleCount: validIdx.length,
    samples,
    meanAbsDeviationPct: meanAbs,
    rmsDeviationPct: rmsPct,
    maxDeviationPct: maxPct,
    stdDeviationPct: stdPct,
    circularity,
    ellipticityPct,
    ellipse,
    centerStabilityPct,
    completeness,
    largestGapDeg,
    wobblePct,
    roughnessPct,
    corners,
  }
}
