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
 *  6. Choose the best hypothesis and decide if it is trustworthy. If not, we
 *     return a failure with an explanation instead of a misleading score.
 */
import { type Circle, type Point, TAU, fitCircleGeometric } from '../analysis/geometry'
import { type BinaryImage, type GrayImage, type RGBAImage, boxBlur, close, components, resizeRGBA, sampleBinary, sauvola, toGray } from './imageOps'
import { type Quad, detectPaper, estimateAspect, rectify } from './paper'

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
      runs.push({ inner: start, outer: r1, innerClipped: r === r0 })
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

interface Trace {
  circle: Circle
  radii: (number | null)[]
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
export function traceStroke(ink: BinaryImage, start: Circle, band = 0.3): Trace | null {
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
    for (let i = 0; i < RAYS; i++) {
      const th = (i * TAU) / RAYS
      const runs = raySamples(ink, c, th, r0, r1)
      if (!runs.length) continue
      let best = runs[0]
      let bestD = Infinity
      for (const run of runs) {
        const mid = (run.inner + run.outer) / 2
        const d = Math.abs(mid - prefer[i])
        if (d < bestD) {
          bestD = d
          best = run
        }
      }
      // Distinct strokes further apart than ~2 stroke widths count as ambiguity.
      if (runs.length > 1) {
        const w = best.outer - best.inner
        if (runs.some((r) => r !== best && Math.abs((r.inner + r.outer) / 2 - (best.inner + best.outer) / 2) > Math.max(6, 3 * w))) multi++
      }
      if (best.innerClipped) clipped++
      radii[i] = best.innerClipped ? best.outer : (best.inner + best.outer) / 2
      widths.push(best.outer - best.inner)
    }
    const valid = radii.filter((r): r is number => r !== null)
    if (valid.length < RAYS * 0.1) return trace
    const filled = clipped > valid.length * 0.5
    const pts: Point[] = []
    radii.forEach((r, i) => {
      if (r !== null) pts.push({ x: c.x + r * Math.cos((i * TAU) / RAYS), y: c.y + r * Math.sin((i * TAU) / RAYS) })
    })
    const refit = fitCircleGeometric(pts, circle) ?? circle
    const R = valid.reduce((a, b) => a + b, 0) / valid.length
    const rmsPct = (100 * Math.sqrt(valid.reduce((a, r) => a + (r - R) ** 2, 0) / valid.length)) / R
    trace = {
      circle: { cx: c.x, cy: c.y, r: R },
      radii,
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
}

export function segmentInk(img: RGBAImage, paperMask: BinaryImage | null): InkResult {
  const gray = boxBlur(toGray(img), 1)
  const minDim = Math.min(img.width, img.height)
  const radius = Math.max(12, Math.round(minDim / 22))
  let ink = sauvola(gray, radius, 0.18, 12, paperMask ?? undefined)
  ink = close(ink, Math.max(1, Math.round(minDim / 450)))
  let count = 0
  for (const v of ink.data) count += v
  return { gray, ink, inkFraction: count / ink.data.length }
}

function circleInsideImage(c: Circle, w: number, h: number) {
  return c.cx > 0 && c.cy > 0 && c.cx < w && c.cy < h
}

export function detectCircle(input: RGBAImage, opts: DetectOptions = {}): DetectionResult {
  if (Math.min(input.width, input.height) < 120) return fail('too-small-image', null)
  let image = resizeRGBA(input, WORK_SIZE)
  const warnings: string[] = []

  // ── 2. Paper & perspective ───────────────────────────────────────────
  const paper = detectPaper(toGray(image))
  let perspectiveCorrected = false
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
      // Inside the rectified sheet: mask out a thin margin to drop the paper edges.
      const m = Math.round(Math.min(rect.width, rect.height) * 0.02)
      const mask: BinaryImage = { width: rect.width, height: rect.height, data: new Uint8Array(rect.width * rect.height) }
      for (let y = m; y < rect.height - m; y++) for (let x = m; x < rect.width - m; x++) mask.data[y * rect.width + x] = 1
      paperMask = mask
    }
  }
  const W = image.width,
    H = image.height
  const minDim = Math.min(W, H)

  // ── 3. Ink ───────────────────────────────────────────────────────────
  const { ink, inkFraction } = segmentInk(image, paperMask)
  if (inkFraction < 0.0005) return fail(inkFraction === 0 ? 'no-ink' : 'low-contrast', image)

  // ── 4–5. Hypotheses ──────────────────────────────────────────────────
  const minR = Math.max(12, minDim * 0.04)
  const maxR = Math.max(W, H) * 0.75
  const hypotheses: { circle: Circle; band: number }[] = []
  if (opts.hint) {
    hypotheses.push({ circle: opts.hint, band: 0.35 })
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
  }
  if (!hypotheses.length) return fail('no-circle', image)

  type Cand = { trace: Trace; quality: number }
  const cands: Cand[] = []
  for (const h of hypotheses) {
    const t = traceStroke(ink, h.circle, h.band)
    if (!t) continue
    // Prefer complete, round, large, unambiguous strokes.
    const quality = t.coverage ** 2 * Math.sqrt(t.circle.r) * Math.exp(-t.rmsPct / 8) * (1 - 0.7 * t.ambiguity)
    cands.push({ trace: t, quality })
  }
  if (!cands.length) return fail('no-circle', image, hypotheses[0].circle)
  cands.sort((a, b) => b.quality - a.quality)
  const best = cands[0].trace

  // Other distinct circles in the picture?
  const others = cands
    .slice(1)
    .filter((c) => c.trace.coverage > 0.8 && c.trace.rmsPct < 12 && Math.hypot(c.trace.circle.cx - best.circle.cx, c.trace.circle.cy - best.circle.cy) > best.circle.r * 0.5)
  if (others.length) warnings.push('More than one circle was found. The most complete, prominent one was analysed — check the overlay.')

  // ── 6. Trust decision ────────────────────────────────────────────────
  if (best.circle.r < minR) return fail('too-small-circle', image, best.circle)
  if (best.coverage < 0.5) return fail(best.coverage < 0.25 ? 'no-circle' : 'incomplete', image, best.circle)
  if (best.rmsPct > 18) return fail('too-irregular', image, best.circle)
  if (best.ambiguity > 0.35) return fail('no-circle', image, best.circle)

  const confidence = Math.max(0, Math.min(1, ((best.coverage - 0.5) / 0.45) * (1 - best.ambiguity) * Math.exp(-best.rmsPct / 25)))
  if (best.coverage < 0.95) warnings.push(`Only ${Math.round(best.coverage * 100)}% of the outline was found. Gaps lower the score.`)
  if (best.ambiguity > 0.15) warnings.push('Other lines run close to the circle. Check that the overlay follows your stroke.')
  if (best.filled) warnings.push('The circle looks filled in; its outer edge was measured.')
  if (!paper.mask && !perspectiveCorrected) warnings.push('Paper edges not visible, so no perspective correction was applied. Photograph from directly above for a fair result.')
  else if (!perspectiveCorrected && opts.perspective !== false)
    warnings.push('Only part of the sheet is visible, so no perspective correction was applied. Photograph from directly above for a fair result.')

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
    paperQuad: paper.quad,
    paperFound: !!paper.mask,
    warnings,
  }
}
