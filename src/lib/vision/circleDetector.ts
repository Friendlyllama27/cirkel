/**
 * CircleDetector — finds a hand-drawn circle in a photo and returns its
 * contour as ordered polylines, ready for the CircleAnalyzer.
 *
 * Pipeline
 *  1. Normalise resolution (longest side → WORK_SIZE px) so photo resolution
 *     doesn't change what we measure.
 *  2. Find the paper. If the full sheet is visible, undo the perspective
 *     (homography to a front-on rectangle) so a tilted camera isn't scored as
 *     an oval.
 *  3. Ink segmentation with a Sauvola adaptive threshold (robust to shadows
 *     and uneven light), restricted to the paper; small specks removed and
 *     small pen gaps bridged with a morphological closing.
 *  4. Circle hypotheses: for every sizeable ink component, a RANSAC circle
 *     fit (tolerates text, ruled lines or scribbles touching the circle).
 *  5. For each hypothesis, cast 720 rays from the center and locate the
 *     stroke along each ray (sub-pixel, bilinear). The stroke *centerline* is
 *     used, which makes the measurement independent of pen thickness. Broken
 *     strokes from separate components are picked up automatically.
 *     Where glare has washed part of the stroke out of the ink mask, the ray
 *     falls back to the faint dark valley in the gray image (only accepted
 *     when it continues smoothly over several rays, so noise can't fake it).
 *  6. Choose the best hypothesis and decide if it is trustworthy. If not, we
 *     return a failure with an explanation instead of a misleading score.
 *     Candidates are ranked by completeness, roundness, size and *darkness*:
 *     a fresh black marker stroke beats the gray ghost of a wiped drawing.
 *  7. Whiteboards: if no clean sheet was found but the drawing sits inside a
 *     board frame (a thick dark border enclosing a bright quadrilateral), the
 *     board is used for perspective correction instead, and the frame is
 *     masked out.
 */
import { type Circle, type Point, TAU, fitCircleGeometric } from '../analysis/geometry'
import { type BinaryImage, type GrayImage, type RGBAImage, boxBlur, close, components, resizeRGBA, sampleBinary, sauvola, toGray } from './imageOps'
import { groupContours } from './contourGrouping'
import { type Quad, detectFramedBoard, detectPaper, estimateAspect, rectify } from './paper'

export const WORK_SIZE = 1000
const RAYS = 720

export type DetectionFailureReason = 'too-small-image' | 'low-contrast' | 'no-ink' | 'no-circle' | 'incomplete' | 'too-irregular' | 'too-small-circle'

export interface DetectOptions {
  /** User-provided approximate circle (in working-image coordinates) to guide detection. */
  hint?: Circle | null
  /** Try perspective correction when the paper sheet is visible (default true). */
  perspective?: boolean
}

export interface DetectionSuccess {
  ok: true
  /** The image the contour refers to (resized, possibly perspective-corrected). */
  image: RGBAImage
  polylines: Point[][]
  closed: boolean[]
  /** The circle used to search (useful as the starting point for manual adjustment). */
  searchCircle: Circle
  strokeWidth: number
  /** 0..1, how sure we are this is the drawn circle. */
  confidence: number
  perspectiveCorrected: boolean
  paperQuad: Quad | null
  paperFound: boolean
  warnings: string[]
}

export interface DetectionFailure {
  ok: false
  reason: DetectionFailureReason
  message: string
  image: RGBAImage | null
  /** Best guess, if any, to seed manual adjustment. */
  searchCircle: Circle | null
}

export type DetectionResult = DetectionSuccess | DetectionFailure

const MESSAGES: Record<DetectionFailureReason, string> = {
  'too-small-image': 'The image is too small to analyse. Please use a photo at least 300 px wide.',
  'low-contrast': 'The drawing is too faint. Try a darker pen and good, even lighting.',
  'no-ink': 'We could not find any drawing in this image.',
  'no-circle': 'We could not find a circle in this image. Make sure the circle is clearly visible and not cut off.',
  incomplete: 'The circle seems incomplete or partly hidden. Draw a closed circle and keep it fully in the photo.',
  'too-irregular': 'This shape is too irregular to be measured reliably as a circle.',
  'too-small-circle': 'The circle is too small in the photo. Move closer so it fills a good part of the picture.',
}

function fail(reason: DetectionFailureReason, image: RGBAImage | null, searchCircle: Circle | null = null): DetectionFailure {
  return { ok: false, reason, message: MESSAGES[reason], image, searchCircle }
}

/** Deterministic PRNG so the same photo always produces the same result. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function circleFrom3(a: Point, b: Point, c: Point): Circle | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y))
  if (Math.abs(d) < 1e-9) return null
  const a2 = a.x * a.x + a.y * a.y,
    b2 = b.x * b.x + b.y * b.y,
    c2 = c.x * c.x + c.y * c.y
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d
  return { cx, cy, r: Math.hypot(a.x - cx, a.y - cy) }
}

/** RANSAC circle fit over a point set, refined by geometric least squares on the inliers. */
export function ransacCircle(pts: Point[], minR: number, maxR: number, seed = 1, iterations = 400): { circle: Circle; inlierFraction: number } | null {
  if (pts.length < 12) return null
  const rand = mulberry32(seed)
  let best: Circle | null = null
  let bestScore = 0
  for (let it = 0; it < iterations; it++) {
    const a = pts[Math.floor(rand() * pts.length)]
    const b = pts[Math.floor(rand() * pts.length)]
    const c = pts[Math.floor(rand() * pts.length)]
    const circ = circleFrom3(a, b, c)
    if (!circ || circ.r < minR || circ.r > maxR) continue
    const tol = Math.max(2.5, circ.r * 0.05)
    // Count inliers, but reward angular coverage (a short dense arc shouldn't win).
    const bins = new Uint8Array(36)
    let inl = 0
    for (const p of pts) {
      const d = Math.abs(Math.hypot(p.x - circ.cx, p.y - circ.cy) - circ.r)
      if (d < tol) {
        inl++
        const ang = Math.atan2(p.y - circ.cy, p.x - circ.cx)
        bins[Math.floor(((ang + Math.PI) / TAU) * 36) % 36] = 1
      }
    }
    let cov = 0
    for (const v of bins) cov += v
    const score = inl * (cov / 36)
    if (score > bestScore) {
      bestScore = score
      best = circ
    }
  }
  if (!best) return null
  // Refine: two rounds of inlier selection + geometric fit.
  let circle = best
  let inliers: Point[] = []
  for (let round = 0; round < 3; round++) {
    const tol = Math.max(2.5, circle.r * (round === 0 ? 0.08 : 0.05))
    inliers = pts.filter((p) => Math.abs(Math.hypot(p.x - circle.cx, p.y - circle.cy) - circle.r) < tol)
    if (inliers.length < 10) break
    const f = fitCircleGeometric(inliers, circle)
    if (!f) break
    circle = f
  }
  return { circle, inlierFraction: inliers.length / pts.length }
}

interface Run {
  inner: number
  outer: number
  innerClipped: boolean
  /** Darkness of the run (0..1), filled in by choosePath. */
  dark: number
}

/** Find ink runs along a ray between radii r0 and r1. */
function raySamples(ink: BinaryImage, c: Point, theta: number, r0: number, r1: number): Run[] {
  const ux = Math.cos(theta),
    uy = Math.sin(theta)
  const step = 0.5
  const runs: Run[] = []
  let inRun = false
  let start = 0
  let prevV = 0
  let prevR = r0
  for (let r = r0; r <= r1; r += step) {
    const v = sampleBinary(ink, c.x + ux * r, c.y + uy * r)
    const on = v >= 0.5
    if (on && !inRun) {
      // Sub-pixel crossing between previous sample and this one.
      const t = r === r0 ? 0 : (0.5 - prevV) / (v - prevV || 1)
      start = r === r0 ? r0 : prevR + t * step
      inRun = true
      runs.push({ inner: start, outer: r1, innerClipped: r === r0, dark: 1 })
    } else if (!on && inRun) {
      const t = (prevV - 0.5) / (prevV - v || 1)
      runs[runs.length - 1].outer = prevR + t * step
      inRun = false
    }
    prevV = v
    prevR = r
  }
  return runs
}

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Gray-level context for the trace: blurred gray image and its local background. */
export interface Shading {
  gray: GrayImage
  background: GrayImage
}

function sampleGray(img: GrayImage, x: number, y: number): number {
  const { width: w, height: h, data } = img
  const cx = Math.max(0, Math.min(w - 1.001, x)),
    cy = Math.max(0, Math.min(h - 1.001, y))
  const x0 = Math.floor(cx),
    y0 = Math.floor(cy)
  const fx = cx - x0,
    fy = cy - y0
  const i = y0 * w + x0
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + w] * (1 - fx) + data[i + w + 1] * fx) * fy
}

/** Relative darkness of the image at (x, y): 0 = background, 1 = black. */
function darknessAt(sh: Shading, x: number, y: number): number {
  const bg = sampleGray(sh.background, x, y)
  return bg > 1 ? Math.max(0, (bg - sampleGray(sh.gray, x, y)) / bg) : 0
}

/**
 * Look for a faint stroke along a ray where the ink mask has nothing — e.g. a
 * marker line washed out by a reflection. Returns the radius of the darkest
 * point near `pred` if it is a real valley (clearly darker than both sides).
 */
function faintStroke(sh: Shading, c: Point, theta: number, pred: number, width: number, r: number): number | null {
  const ux = Math.cos(theta),
    uy = Math.sin(theta)
  const win = Math.max(3 * width, 0.05 * r)
  const g = (rr: number) => sampleGray(sh.gray, c.x + ux * rr, c.y + uy * rr)
  let bestR = -1,
    bestV = Infinity
  for (let rr = Math.max(1, pred - win); rr <= pred + win; rr += 0.5) {
    const v = g(rr)
    if (v < bestV) {
      bestV = v
      bestR = rr
    }
  }
  if (bestR < 0) return null
  const side = width + 3
  const lighter = Math.min(g(bestR - side), g(bestR + side))
  const depth = lighter - bestV
  if (depth < Math.max(5, 0.03 * lighter)) return null
  // Sub-pixel: parabola through the minimum and its neighbours.
  const a = g(bestR - 0.5),
    b = g(bestR + 0.5)
  const den = a - 2 * bestV + b
  const off = den > 1e-6 ? Math.max(-0.5, Math.min(0.5, (0.25 * (a - b)) / den)) : 0
  return bestR + off
}

interface PathState {
  r: number
  cost: number
  run: Run | null
  gap: number
  back: PathState | null
}

/**
 * Pick one ink run per ray so that the chosen runs form the darkest
 * *continuous* stroke (dynamic programming / beam search around the circle).
 * Picking the run nearest to a guess, ray by ray, can hop between strokes
 * where several lie close together — e.g. a fresh line among the faint rings
 * of earlier, wiped circles, or the board frame where the stroke is too thin
 * to see. Here a jump between strokes costs more than a short gap, and darker
 * runs are worth more than faint ones.
 */
function choosePath(allRuns: Run[][], c: Point, prefer: number[], r: number, shading?: Shading): (Run | null)[] {
  const n = allRuns.length
  for (let i = 0; i < n; i++) {
    const th = (i * TAU) / n
    for (const run of allRuns[i]) {
      if (!shading) {
        run.dark = 1
        continue
      }
      let d = 0
      for (let rr = run.inner; rr <= run.outer + 1e-6; rr += 0.5) d = Math.max(d, darknessAt(shading, c.x + rr * Math.cos(th), c.y + rr * Math.sin(th)))
      run.dark = d
    }
  }
  const drift = 0.6 + 0.004 * r // radius change per ray that a real stroke can make for free
  const jumpCost = 0.25 // per pixel beyond the allowed drift
  const pull = 0.5 // weak preference for the expected radius (breaks ties)
  const BEAM = 12
  // Start a little before ray 0 and go once around plus an overlap, so the
  // path at the start is settled by its neighbours too.
  const lead = Math.round(n / 8)
  let states: PathState[] = [{ r: prefer[(n - lead) % n], cost: 0, run: null, gap: 0, back: null }]
  const steps = n + lead
  for (let k = 0; k < steps; k++) {
    const i = (k - lead + n) % n
    const next: PathState[] = []
    for (const run of allRuns[i]) {
      const m = run.innerClipped ? run.outer : (run.inner + run.outer) / 2
      let best: PathState | null = null
      let bestCost = Infinity
      for (const p of states) {
        const allowed = drift * (1 + p.gap)
        const jump = Math.max(0, Math.abs(m - p.r) - allowed)
        const cst = p.cost + jumpCost * jump
        if (cst < bestCost) {
          bestCost = cst
          best = p
        }
      }
      next.push({ r: m, cost: bestCost - run.dark + (pull * Math.abs(m - prefer[i])) / r, run, gap: 0, back: best })
    }
    for (const p of states) next.push({ r: p.r, cost: p.cost, run: null, gap: p.gap + 1, back: p })
    // Merge near-duplicates and keep the best few.
    next.sort((a, b) => a.cost - b.cost)
    const kept: PathState[] = []
    for (const s of next) {
      if (kept.some((q) => Math.abs(q.r - s.r) < 1 && (q.run === null) === (s.run === null))) continue
      kept.push(s)
      if (kept.length >= BEAM) break
    }
    states = kept
  }
  const out: (Run | null)[] = new Array(n).fill(null)
  let s: PathState | null = states[0]
  for (let k = steps - 1; k >= lead && s; k--) {
    out[(k - lead) % n] = s.run
    s = s.back
  }
  return out
}

interface Trace {
  circle: Circle
  radii: (number | null)[]
  /** Rays whose radius came from a faint (washed-out) stroke rather than the ink mask. */
  faint: number
  /** Median darkness of the stroke (0..1, relative to the local background). */
  darkness: number
  coverage: number
  strokeWidth: number
  ambiguity: number
  rmsPct: number
  filled: boolean
}

/**
 * Trace the stroke around a circle hypothesis with RAYS rays, then refit and
 * trace again (twice) so the result does not depend on the initial guess.
 */
export function traceStroke(ink: BinaryImage, start: Circle, band = 0.3, shading?: Shading): Trace | null {
  let circle = start
  let prefer: number[] = new Array(RAYS).fill(start.r)
  let trace: Trace | null = null
  for (let pass = 0; pass < 3; pass++) {
    const c = { x: circle.cx, y: circle.cy }
    const r0 = Math.max(1, circle.r * (1 - band))
    const r1 = circle.r * (1 + band)
    const radii: (number | null)[] = new Array(RAYS).fill(null)
    const widths: number[] = []
    let multi = 0
    let clipped = 0
    const allRuns: Run[][] = []
    for (let i = 0; i < RAYS; i++) allRuns.push(raySamples(ink, c, (i * TAU) / RAYS, r0, r1))
    const chosen = choosePath(allRuns, c, prefer, circle.r, shading)
    for (let i = 0; i < RAYS; i++) {
      const best = chosen[i]
      if (!best) continue
      const runs = allRuns[i]
      // Distinct strokes further apart than ~2 stroke widths count as ambiguity,
      // unless they are much fainter (e.g. the ghost of a wiped drawing).
      if (runs.length > 1) {
        const w = best.outer - best.inner
        const mid = (best.inner + best.outer) / 2
        if (runs.some((r) => r !== best && Math.abs((r.inner + r.outer) / 2 - mid) > Math.max(6, 3 * w) && r.dark >= 0.6 * best.dark)) multi++
      }
      if (best.innerClipped) clipped++
      radii[i] = best.innerClipped ? best.outer : (best.inner + best.outer) / 2
      widths.push(best.outer - best.inner)
    }
    if (widths.length < RAYS * 0.1) return trace
    // Bridge gaps in the ink with faint strokes (glare), but only along runs
    // that continue smoothly from ray to ray.
    let faint = 0
    if (shading) {
      const w = median(widths)
      const cand: (number | null)[] = radii.map((r, i) => (r === null ? faintStroke(shading, c, (i * TAU) / RAYS, prefer[i], w, circle.r) : null))
      const maxStep = 1.5 + 0.005 * circle.r
      let i = 0
      while (i < RAYS) {
        if (cand[i] === null) {
          i++
          continue
        }
        let j = i
        while (j + 1 < RAYS && cand[j + 1] !== null && Math.abs((cand[j + 1] as number) - (cand[j] as number)) <= maxStep) j++
        // Anchor: the run must also join the ink trace (or another run) smoothly at one end.
        const before = radii[(i - 1 + RAYS) % RAYS]
        const after = radii[(j + 1) % RAYS]
        const anchored = (before !== null && Math.abs(before - (cand[i] as number)) <= 3 * maxStep) || (after !== null && Math.abs(after - (cand[j] as number)) <= 3 * maxStep)
        if (j - i + 1 >= 6 && anchored) {
          for (let k = i; k <= j; k++) radii[k] = cand[k]
          faint += j - i + 1
        }
        i = j + 1
      }
    }
    const valid = radii.filter((r): r is number => r !== null)
    const filled = clipped > valid.length * 0.5
    const pts: Point[] = []
    radii.forEach((r, i) => {
      if (r !== null) pts.push({ x: c.x + r * Math.cos((i * TAU) / RAYS), y: c.y + r * Math.sin((i * TAU) / RAYS) })
    })
    const refit = fitCircleGeometric(pts, circle) ?? circle
    const R = valid.reduce((a, b) => a + b, 0) / valid.length
    const rmsPct = (100 * Math.sqrt(valid.reduce((a, r) => a + (r - R) ** 2, 0) / valid.length)) / R
    const dark: number[] = []
    if (shading)
      for (let i = 0; i < RAYS; i += 4) {
        const r = radii[i]
        if (r !== null) dark.push(darknessAt(shading, c.x + r * Math.cos((i * TAU) / RAYS), c.y + r * Math.sin((i * TAU) / RAYS)))
      }
    trace = {
      circle: { cx: c.x, cy: c.y, r: R },
      radii,
      faint,
      darkness: shading ? median(dark) : 1,
      coverage: valid.length / RAYS,
      strokeWidth: median(widths),
      ambiguity: multi / Math.max(1, valid.length),
      rmsPct,
      filled,
    }
    // Next pass: re-centre and prefer a smoothed version of this profile, which
    // keeps the trace on the same stroke where strokes overlap.
    const win = Math.round(RAYS / 36)
    prefer = radii.map((_, i) => {
      const local: number[] = []
      for (let j = -win; j <= win; j++) {
        const v = radii[(i + j + RAYS) % RAYS]
        if (v !== null) local.push(v)
      }
      return local.length ? median(local) : refit.r
    })
    // Shift preferred radii to the new center approximately.
    const dx = refit.cx - circle.cx,
      dy = refit.cy - circle.cy
    prefer = prefer.map((p, i) => p - (dx * Math.cos((i * TAU) / RAYS) + dy * Math.sin((i * TAU) / RAYS)))
    circle = refit
  }
  return trace
}

/** Turn the ray samples into polylines (split at gaps) in image coordinates. */
export function traceToPolylines(t: Trace): { polylines: Point[][]; closed: boolean[] } {
  const { radii, circle } = t
  const n = radii.length
  const valid = radii.map((r) => r !== null)
  if (valid.every(Boolean)) {
    return {
      polylines: [radii.map((r, i) => ({ x: circle.cx + (r as number) * Math.cos((i * TAU) / n), y: circle.cy + (r as number) * Math.sin((i * TAU) / n) }))],
      closed: [true],
    }
  }
  // Start right after a gap so runs don't wrap.
  let start = valid.findIndex((v, i) => v && !valid[(i - 1 + n) % n])
  if (start < 0) start = 0
  const polylines: Point[][] = []
  let cur: Point[] = []
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n
    const r = radii[i]
    if (r === null) {
      if (cur.length) polylines.push(cur)
      cur = []
      continue
    }
    cur.push({ x: circle.cx + r * Math.cos((i * TAU) / n), y: circle.cy + r * Math.sin((i * TAU) / n) })
  }
  if (cur.length) polylines.push(cur)
  const kept = polylines.filter((p) => p.length >= 2)
  return { polylines: kept, closed: kept.map(() => false) }
}

export interface InkResult {
  gray: GrayImage
  ink: BinaryImage
  inkFraction: number
  shading: Shading
}

export function segmentInk(img: RGBAImage, paperMask: BinaryImage | null): InkResult {
  const gray = boxBlur(toGray(img), 1)
  const minDim = Math.min(img.width, img.height)
  const radius = Math.max(12, Math.round(minDim / 22))
  let ink = sauvola(gray, radius, 0.18, 12, paperMask ?? undefined)
  // Relative darkness floor: keep only pixels that are a reasonable fraction
  // as dark as the darkest ink in the picture. Faint gray leftovers on a wiped
  // whiteboard, ruled lines and the halo around reflections drop out, while a
  // shadow (which darkens ink and paper alike) changes nothing.
  const background = boxBlur(gray, radius)
  // The reference is the ink away from the photo edge: a black frame or shelf
  // would otherwise set the bar too high for a thin marker line.
  const edge = edgeStructureMask(ink)
  const rel = new Float32Array(ink.data.length)
  const hist = new Uint32Array(101)
  let n = 0
  for (let i = 0; i < ink.data.length; i++) {
    if (!ink.data[i]) continue
    const bg = background.data[i]
    rel[i] = bg > 1 ? Math.max(0, (bg - gray.data[i]) / bg) : 0
    if (edge.data[i]) continue
    hist[Math.min(100, Math.round(rel[i] * 100))]++
    n++
  }
  if (n) {
    let acc = 0,
      p90 = 0
    for (let k = 0; k <= 100; k++) {
      acc += hist[k]
      if (acc >= n * 0.9) {
        p90 = k / 100
        break
      }
    }
    const floor = Math.max(0.06, 0.3 * p90)
    for (let i = 0; i < ink.data.length; i++) if (ink.data[i] && !edge.data[i] && rel[i] < floor) ink.data[i] = 0
  }
  ink = close(ink, Math.max(1, Math.round(minDim / 450)))
  let count = 0
  for (const v of ink.data) count += v
  return { gray, ink, inkFraction: count / ink.data.length, shading: { gray, background } }
}

function circleInsideImage(c: Circle, w: number, h: number) {
  return c.cx > 0 && c.cy > 0 && c.cx < w && c.cy < h
}

interface Search {
  best: Trace
  /** Other plausible, distinct circles. */
  others: number
}

type SearchResult = { ok: true; search: Search } | { ok: false; reason: DetectionFailureReason; circle: Circle | null }

/**
 * Remove large structures that run into the photo edge: the whiteboard frame,
 * the marker tray, a shelf or the wall. A drawn circle that is fully in the
 * picture never touches the edge, and these long dark bands otherwise attract
 * the trace wherever the real stroke is faint.
 */
export function dropEdgeStructures(ink: BinaryImage): BinaryImage {
  const edge = edgeStructureMask(ink)
  const out: BinaryImage = { width: ink.width, height: ink.height, data: new Uint8Array(ink.data) }
  for (let i = 0; i < out.data.length; i++) if (edge.data[i]) out.data[i] = 0
  return out
}

/** Pixels of ink components that touch the photo edge and span at least half of it. */
function edgeStructureMask(ink: BinaryImage): BinaryImage {
  const { width: w, height: h } = ink
  const { comps } = components(ink, 1)
  const out: BinaryImage = { width: w, height: h, data: new Uint8Array(w * h) }
  for (const c of comps) {
    const touches = c.minX === 0 || c.minY === 0 || c.maxX === w - 1 || c.maxY === h - 1
    if (!touches) continue
    if (c.maxX - c.minX + 1 >= 0.5 * w || c.maxY - c.minY + 1 >= 0.5 * h) for (const p of c.pixels) out.data[p] = 1
  }
  return out
}

/** Steps 3–6 on a prepared (resized / rectified) image. */
function searchCircle(image: RGBAImage, paperMask: BinaryImage | null, hint: Circle | null | undefined): SearchResult & { inkInfo: InkResult } {
  const inkInfo = segmentInk(image, paperMask)
  if (inkInfo.inkFraction < 0.0005) return { ok: false, reason: inkInfo.inkFraction === 0 ? 'no-ink' : 'low-contrast', circle: null, inkInfo }
  // First without the structures along the photo edge (frame, tray, wall);
  // if that leaves nothing usable, with everything.
  const trimmed = dropEdgeStructures(inkInfo.ink)
  const first = searchInk(image, trimmed, inkInfo.shading, hint)
  if (first.ok) return { ...first, inkInfo }
  return { ...searchInk(image, inkInfo.ink, inkInfo.shading, hint), inkInfo }
}

function searchInk(image: RGBAImage, ink: BinaryImage, shading: Shading, hint: Circle | null | undefined): SearchResult {
  const W = image.width,
    H = image.height
  const minDim = Math.min(W, H)

  const minR = Math.max(12, minDim * 0.04)
  const maxR = Math.max(W, H) * 0.75
  const hypotheses: { circle: Circle; band: number }[] = []
  if (hint) {
    hypotheses.push({ circle: hint, band: 0.35 })
  } else {
    const { comps } = components(ink, Math.max(20, Math.round(minDim * 0.08)))
    comps.sort((a, b) => b.area - a.area)
    for (const comp of comps.slice(0, 12)) {
      const span = Math.max(comp.maxX - comp.minX, comp.maxY - comp.minY)
      if (span < minR * 1.6) continue
      // Subsample pixels for RANSAC.
      const stride = Math.max(1, Math.floor(comp.pixels.length / 2500))
      const pts: Point[] = []
      for (let i = 0; i < comp.pixels.length; i += stride) {
        const p = comp.pixels[i]
        pts.push({ x: p % W, y: Math.floor(p / W) })
      }
      const fit = ransacCircle(pts, minR, maxR, comp.label)
      if (fit && circleInsideImage(fit.circle, W, H)) hypotheses.push({ circle: fit.circle, band: 0.3 })
    }
    // Circles drawn with several strokes: link the contours of neighbouring
    // strokes into one circle (a single short arc says little about the circle).
    for (const g of groupContours(ink, minR, maxR)) hypotheses.push({ circle: g.circle, band: 0.3 })
  }
  if (!hypotheses.length) return { ok: false, reason: 'no-circle', circle: null }

  const traces: Trace[] = []
  for (const h of hypotheses) {
    const t = traceStroke(ink, h.circle, h.band, shading)
    if (t) traces.push(t)
  }
  if (!traces.length) return { ok: false, reason: 'no-circle', circle: hypotheses[0].circle }
  // Prefer complete, round, large, unambiguous — and dark — strokes. Darkness
  // is relative to the darkest candidate, so a fresh marker line beats the
  // gray ghost of a wiped drawing, but a uniformly light drawing is fine.
  const maxDark = Math.max(...traces.map((t) => t.darkness))
  const darkFactor = (t: Trace) => Math.min(1, t.darkness / (0.6 * maxDark || 1)) ** 2
  const quality = (t: Trace) => t.coverage ** 2 * Math.sqrt(t.circle.r) * Math.exp(-t.rmsPct / 8) * (1 - 0.7 * t.ambiguity) * darkFactor(t)
  const cands = traces.map((trace) => ({ trace, quality: quality(trace) })).sort((a, b) => b.quality - a.quality)
  const best = cands[0].trace
  const others = cands
    .slice(1)
    .filter(
      (c) =>
        c.trace.coverage > 0.8 &&
        c.trace.rmsPct < 12 &&
        darkFactor(c.trace) > 0.8 &&
        Math.hypot(c.trace.circle.cx - best.circle.cx, c.trace.circle.cy - best.circle.cy) > best.circle.r * 0.5,
    ).length
  return { ok: true, search: { best, others } }
}

/** Square mask of the rectified sheet/board, minus a thin margin that would contain its edges. */
function marginMask(w: number, h: number): BinaryImage {
  const m = Math.round(Math.min(w, h) * 0.02)
  const mask: BinaryImage = { width: w, height: h, data: new Uint8Array(w * h) }
  for (let y = m; y < h - m; y++) for (let x = m; x < w - m; x++) mask.data[y * w + x] = 1
  return mask
}

export function detectCircle(input: RGBAImage, opts: DetectOptions = {}): DetectionResult {
  if (Math.min(input.width, input.height) < 120) return fail('too-small-image', null)
  const resized = resizeRGBA(input, WORK_SIZE)
  let image = resized
  const warnings: string[] = []

  // ── 2. Paper & perspective ───────────────────────────────────────────
  const paper = detectPaper(toGray(image))
  let perspectiveCorrected = false
  let boardFound = false
  let quad: Quad | null = paper.quad
  // The paper mask is only trusted when the whole sheet is visible as a clean
  // quadrilateral; a partial mask can be fooled by shadows on the paper.
  let paperMask: BinaryImage | null = null
  // Deterministic: re-running with the same settings yields the same image,
  // so a manual hint given on the displayed image stays valid.
  if (paper.quad && opts.perspective !== false) {
    const aspect = estimateAspect(paper.quad, image.width, image.height)
    const rect = rectify(image, paper.quad, aspect, WORK_SIZE)
    if (rect.width > 150 && rect.height > 150) {
      image = rect
      perspectiveCorrected = true
      paperMask = marginMask(rect.width, rect.height)
    }
  }

  let found = searchCircle(image, paperMask, opts.hint)

  // ── 7. Whiteboard frame ──────────────────────────────────────────────
  // Decided from the un-hinted search only, so the output image is the same
  // with and without a manual hint.
  if (!perspectiveCorrected && opts.perspective !== false) {
    const auto = opts.hint ? searchCircle(image, null, null) : found
    if (auto.ok) {
      const b = auto.search.best
      const board = detectFramedBoard(auto.inkInfo.ink, Math.max(2.5 * b.strokeWidth, Math.min(image.width, image.height) * 0.008), b.circle)
      if (board) {
        const aspect = estimateAspect(board, image.width, image.height)
        const rect = rectify(image, board, aspect, WORK_SIZE)
        if (rect.width > 150 && rect.height > 150) {
          const mask = marginMask(rect.width, rect.height)
          const again = searchCircle(rect, mask, opts.hint)
          if (again.ok || !found.ok) {
            image = rect
            paperMask = mask
            found = again
            perspectiveCorrected = true
            boardFound = true
            quad = board
          }
        }
      }
    }
  }

  if (!found.ok) {
    if (found.reason === 'no-ink' || found.reason === 'low-contrast') return fail(found.reason, image)
    return fail(found.reason, image, found.circle)
  }
  const { best, others } = found.search
  const minDim = Math.min(image.width, image.height)
  const minR = Math.max(12, minDim * 0.04)
  if (others) warnings.push('More than one circle was found. The most complete, prominent one was analysed — check the overlay.')

  // ── 6. Trust decision ────────────────────────────────────────────────
  if (best.circle.r < minR) return fail('too-small-circle', image, best.circle)
  if (best.coverage < 0.5) return fail(best.coverage < 0.25 ? 'no-circle' : 'incomplete', image, best.circle)
  if (best.rmsPct > 18) return fail('too-irregular', image, best.circle)
  if (best.ambiguity > 0.35) return fail('no-circle', image, best.circle)

  // Strokes recovered only from faint traces count a little less towards confidence.
  const solid = best.coverage - (0.5 * best.faint) / RAYS
  const confidence = Math.max(0, Math.min(1, ((solid - 0.5) / 0.45) * (1 - best.ambiguity) * Math.exp(-best.rmsPct / 25)))
  if (best.coverage < 0.95) warnings.push(`Only ${Math.round(best.coverage * 100)}% of the outline was found. Gaps lower the score.`)
  if (best.faint > RAYS * 0.05) warnings.push('Part of the stroke is very faint (glare or a dry pen?). Check that the overlay follows your stroke.')
  if (best.ambiguity > 0.15) warnings.push('Other lines run close to the circle. Check that the overlay follows your stroke.')
  if (best.filled) warnings.push('The circle looks filled in; its outer edge was measured.')
  if (!perspectiveCorrected && !paper.mask) warnings.push('Paper edges not visible, so no perspective correction was applied. Photograph from directly above for a fair result.')
  else if (!perspectiveCorrected && opts.perspective !== false)
    warnings.push('Only part of the sheet is visible, so no perspective correction was applied. Photograph from directly above for a fair result.')
  if (boardFound) warnings.push('Whiteboard frame found; the photo was straightened using the board.')

  const { polylines, closed } = traceToPolylines(best)
  return {
    ok: true,
    image,
    polylines,
    closed,
    searchCircle: best.circle,
    strokeWidth: best.strokeWidth,
    confidence,
    perspectiveCorrected,
    paperQuad: quad,
    paperFound: !!paper.mask || boardFound,
    warnings,
  }
}
