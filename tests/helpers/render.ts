/**
 * Synthetic photo renderer for detector tests: draws strokes onto a "paper"
 * raster, then photographs it with an optional perspective transform,
 * lighting gradient, shadows and sensor noise.
 */
import type { Point } from '../../src/lib/analysis/geometry'
import type { RGBAImage } from '../../src/lib/vision/imageOps'
import { applyH, homography } from '../../src/lib/vision/paper'

export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

export interface Stroke {
  points: Point[]
  width: number | ((t: number) => number)
  darkness?: number // 0..1
  closed?: boolean
}

export interface PaperSpec {
  width: number
  height: number
  strokes: Stroke[]
  color?: number
}

/** Rasterise strokes into a paper-space ink coverage map (0..1). */
export function renderPaper(spec: PaperSpec): Float32Array {
  const { width: W, height: H } = spec
  const ink = new Float32Array(W * H)
  for (const s of spec.strokes) {
    const pts = s.closed ? [...s.points, s.points[0]] : s.points
    let total = 0
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    let acc = 0
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      const n = Math.max(1, Math.ceil(len / 0.35))
      for (let k = 0; k < n; k++) {
        const t = k / n
        const x = a.x + (b.x - a.x) * t
        const y = a.y + (b.y - a.y) * t
        const w = typeof s.width === 'number' ? s.width : s.width((acc + len * t) / total)
        const rad = w / 2
        const dark = s.darkness ?? 0.85
        for (let yy = Math.floor(y - rad - 1); yy <= Math.ceil(y + rad + 1); yy++) {
          if (yy < 0 || yy >= H) continue
          for (let xx = Math.floor(x - rad - 1); xx <= Math.ceil(x + rad + 1); xx++) {
            if (xx < 0 || xx >= W) continue
            const d = Math.hypot(xx + 0.5 - x, yy + 0.5 - y)
            const cov = Math.max(0, Math.min(1, rad + 0.5 - d)) * dark
            const i = yy * W + xx
            if (cov > ink[i]) ink[i] = cov
          }
        }
      }
      acc += len
    }
  }
  return ink
}

export interface PhotoSpec {
  paper: PaperSpec
  /** Output image size. */
  width: number
  height: number
  /** Where the paper corners land in the photo (TL, TR, BR, BL). Default: paper fills the photo. */
  corners?: Point[]
  tableColor?: [number, number, number]
  /** Multiplicative lighting function over photo coords → 0..1.2 */
  lighting?: (x: number, y: number) => number
  noise?: number
  seed?: number
  inkColor?: [number, number, number]
}

export function photograph(spec: PhotoSpec): RGBAImage {
  const { paper, width, height } = spec
  const ink = renderPaper(paper)
  const corners = spec.corners ?? [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ]
  const Hinv = homography(corners, [
    { x: 0, y: 0 },
    { x: paper.width, y: 0 },
    { x: paper.width, y: paper.height },
    { x: 0, y: paper.height },
  ])!
  const rand = rng(spec.seed ?? 1)
  const data = new Uint8ClampedArray(width * height * 4)
  const table = spec.tableColor ?? [70, 60, 52]
  const inkC = spec.inkColor ?? [25, 30, 60]
  const pc = paper.color ?? 245
  // 2×2 supersampling for anti-aliased paper edges
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let r = 0,
        g = 0,
        b = 0
      for (const [ox, oy] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ]) {
        const p = applyH(Hinv, { x: x + ox, y: y + oy })
        if (p.x >= 0 && p.y >= 0 && p.x < paper.width && p.y < paper.height) {
          const px = Math.min(paper.width - 1, Math.floor(p.x)),
            py = Math.min(paper.height - 1, Math.floor(p.y))
          const c = ink[py * paper.width + px]
          r += pc * (1 - c) + inkC[0] * c
          g += pc * (1 - c) + inkC[1] * c
          b += (pc - 5) * (1 - c) + inkC[2] * c
        } else {
          r += table[0]
          g += table[1]
          b += table[2]
        }
      }
      const L = spec.lighting ? spec.lighting(x, y) : 1
      const n = spec.noise ?? 0
      const o = (y * width + x) * 4
      data[o] = (r / 4) * L + (rand() - 0.5) * n
      data[o + 1] = (g / 4) * L + (rand() - 0.5) * n
      data[o + 2] = (b / 4) * L + (rand() - 0.5) * n
      data[o + 3] = 255
    }
  return { width, height, data }
}

export function circleCurve(cx: number, cy: number, r: number, n = 720, rfn?: (t: number) => number, from = 0, to = Math.PI * 2): Point[] {
  return Array.from({ length: n }, (_, i) => {
    const t = from + ((to - from) * i) / n
    const rr = rfn ? rfn(t) : r
    return { x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t) }
  })
}

/** A plausible hand-drawn circle: low-frequency wobble, tremor, slight overlap at the end. */
export function handDrawn(cx: number, cy: number, r: number, seed: number, amount = 1): Point[] {
  const rand = rng(seed)
  const harmonics = Array.from({ length: 6 }, (_, k) => ({
    k: k + 2,
    a: ((rand() - 0.5) * 0.05 * amount) / (k + 1),
    p: rand() * Math.PI * 2,
  }))
  const pts: Point[] = []
  const n = 1000
  const extra = 0.04 // 4% overlap past the start
  let tremor = 0
  for (let i = 0; i < n * (1 + extra); i++) {
    const t = (i / n) * Math.PI * 2
    tremor = tremor * 0.9 + (rand() - 0.5) * 0.004 * amount
    let rr = 1 + tremor
    for (const h of harmonics) rr += h.a * Math.cos(h.k * t + h.p)
    // the end drifts slightly outward like a real closing stroke
    if (i >= n) rr += 0.012 * ((i - n) / (n * extra))
    pts.push({ x: cx + r * rr * Math.cos(t), y: cy + r * rr * Math.sin(t) })
  }
  return pts
}

/**
 * Where the corners of a paper sheet (pw×ph, centred on the optical axis)
 * land in a pinhole-camera photo of size W×H with focal length f, after
 * rotating the sheet by `tiltX` (about the x-axis), `tiltY` (about y) and
 * `roll` (in-plane), all in degrees, at distance `dist`.
 */
export function cameraCorners(pw: number, ph: number, W: number, H: number, opts: { f: number; dist: number; tiltX?: number; tiltY?: number; roll?: number }): Point[] {
  const rad = Math.PI / 180
  const ax = (opts.tiltX ?? 0) * rad,
    ay = (opts.tiltY ?? 0) * rad,
    az = (opts.roll ?? 0) * rad
  return [
    [0, 0],
    [pw, 0],
    [pw, ph],
    [0, ph],
  ].map(([px, py]) => {
    let x = px - pw / 2,
      y = py - ph / 2,
      z = 0
    ;[x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)]
    ;[y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)]
    ;[x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)]
    z += opts.dist
    return { x: W / 2 + (opts.f * x) / z, y: H / 2 + (opts.f * y) / z }
  })
}
