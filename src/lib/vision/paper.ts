/**
 * Paper detection and perspective correction.
 *
 * A circle photographed at an angle becomes an ellipse. If we simply measured
 * it we would blame the player for the camera angle. When the sheet of paper
 * is visible as a quadrilateral, we know it is really a rectangle, so we can
 * compute the homography that maps it back to a rectangle and measure the
 * circle in that "front-on" view.
 *
 * The paper's true aspect ratio is recovered from the quadrilateral with the
 * method of Zhang & He ("Whiteboard scanning and image enhancement", 2007),
 * assuming square pixels and a principal point in the image center.
 */
import { type Point } from '../analysis/geometry'
import { type BinaryImage, type GrayImage, type RGBAImage, boxBlur, components, erode, fillHoles, otsu, resizeGray } from './imageOps'

export type Quad = [Point, Point, Point, Point] // TL, TR, BR, BL

export interface PaperResult {
  /** Paper region mask at the gray image's resolution (null = no paper found). */
  mask: BinaryImage | null
  /** Corner quadrilateral, only if the full sheet is visible. */
  quad: Quad | null
  areaFraction: number
}

function cross(o: Point, a: Point, b: Point) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

export function convexHull(pts: Point[]): Point[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
  if (p.length < 3) return p
  const lower: Point[] = []
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop()
    lower.push(q)
  }
  const upper: Point[] = []
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop()
    upper.push(q)
  }
  upper.pop()
  lower.pop()
  return lower.concat(upper)
}

function triArea(a: Point, b: Point, c: Point) {
  return Math.abs(cross(a, b, c)) / 2
}

/** Largest-area quadrilateral with vertices on the convex hull. */
export function maxAreaQuad(hull: Point[]): Point[] | null {
  let h = hull
  if (h.length < 4) return null
  if (h.length > 64) {
    const step = h.length / 64
    h = Array.from({ length: 64 }, (_, i) => hull[Math.floor(i * step)])
  }
  const n = h.length
  let best = -1
  let bestQ: Point[] | null = null
  for (let i = 0; i < n; i++) {
    for (let k = i + 2; k < n; k++) {
      let a1 = 0,
        j1 = -1
      for (let j = i + 1; j < k; j++) {
        const a = triArea(h[i], h[j], h[k])
        if (a > a1) {
          a1 = a
          j1 = j
        }
      }
      let a2 = 0,
        l1 = -1
      for (let l = k + 1; l < n + i; l++) {
        const a = triArea(h[i], h[k], h[l % n])
        if (a > a2) {
          a2 = a
          l1 = l % n
        }
      }
      if (j1 >= 0 && l1 >= 0 && a1 + a2 > best) {
        best = a1 + a2
        bestQ = [h[i], h[j1], h[k], h[l1]]
      }
    }
  }
  return bestQ
}

/** Order 4 points as TL, TR, BR, BL. */
export function orderQuad(pts: Point[]): Quad {
  const c = pts.reduce((a, p) => ({ x: a.x + p.x / 4, y: a.y + p.y / 4 }), { x: 0, y: 0 })
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x))
  // atan2 order starting from -π: TL(-3π/4), TR(-π/4), BR(π/4), BL(3π/4)
  return [sorted[0], sorted[1], sorted[2], sorted[3]]
}

function polyAreaAbs(q: Point[]) {
  let a = 0
  for (let i = 0; i < q.length; i++) a += q[i].x * q[(i + 1) % q.length].y - q[(i + 1) % q.length].x * q[i].y
  return Math.abs(a / 2)
}

/**
 * Find the sheet of paper: the largest bright region (Otsu threshold on a
 * blurred, low-resolution copy), with ink "holes" filled.
 */
export function detectPaper(gray: GrayImage): PaperResult {
  const scale = Math.min(1, 256 / Math.max(gray.width, gray.height))
  const sw = Math.max(8, Math.round(gray.width * scale))
  const sh = Math.max(8, Math.round(gray.height * scale))
  const small = boxBlur(resizeGray(gray, sw, sh), 1)
  const t = otsu(small)
  // Require real separation between paper and background.
  let lo = 0,
    hi = 0,
    nlo = 0,
    nhi = 0
  for (const v of small.data) {
    if (v > t) {
      hi += v
      nhi++
    } else {
      lo += v
      nlo++
    }
  }
  if (!nlo || !nhi || hi / nhi - lo / nlo < 35) return { mask: null, quad: null, areaFraction: 1 }
  const bright: BinaryImage = { width: sw, height: sh, data: new Uint8Array(sw * sh) }
  for (let i = 0; i < small.data.length; i++) bright.data[i] = small.data[i] > t ? 1 : 0
  const { comps } = components(bright, 1)
  if (!comps.length) return { mask: null, quad: null, areaFraction: 1 }
  const biggest = comps.reduce((a, b) => (b.area > a.area ? b : a))
  const only: BinaryImage = { width: sw, height: sh, data: new Uint8Array(sw * sh) }
  for (const p of biggest.pixels) only.data[p] = 1
  const filled = fillHoles(only)
  let area = 0
  for (const v of filled.data) area += v
  const areaFraction = area / (sw * sh)
  if (areaFraction < 0.12 || areaFraction > 0.985) return { mask: null, quad: null, areaFraction }

  // Upscale the mask to the full gray resolution.
  const mask: BinaryImage = { width: gray.width, height: gray.height, data: new Uint8Array(gray.width * gray.height) }
  for (let y = 0; y < gray.height; y++) {
    const sy = Math.min(sh - 1, Math.floor(y * scale))
    for (let x = 0; x < gray.width; x++) mask.data[y * gray.width + x] = filled.data[sy * sw + Math.min(sw - 1, Math.floor(x * scale))]
  }

  // Quadrilateral: only if the sheet doesn't touch the image border.
  let touches = 0
  let boundary: Point[] = []
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x
      if (!filled.data[i]) continue
      const edge = x === 0 || y === 0 || x === sw - 1 || y === sh - 1
      if (edge) touches++
      if (edge || !filled.data[i - 1] || !filled.data[i + 1] || !filled.data[i - sw] || !filled.data[i + sw]) boundary.push({ x: (x + 0.5) / scale, y: (y + 0.5) / scale })
    }
  let quad: Quad | null = null
  if (touches < 3) {
    const hull = convexHull(boundary)
    const q = maxAreaQuad(hull)
    if (q) {
      const ordered = orderQuad(q)
      const qa = polyAreaAbs(ordered)
      const fullArea = area / (scale * scale)
      const angles = ordered.map((p, i) => {
        const a = ordered[(i + 3) % 4]
        const b = ordered[(i + 1) % 4]
        const v1 = { x: a.x - p.x, y: a.y - p.y }
        const v2 = { x: b.x - p.x, y: b.y - p.y }
        return (Math.acos((v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y))) * 180) / Math.PI
      })
      if (qa / fullArea > 0.93 && qa / fullArea < 1.07 && angles.every((a) => a > 40 && a < 140)) quad = ordered
    }
  }
  boundary = []
  return { mask: erode(mask, Math.max(2, Math.round(Math.min(gray.width, gray.height) * 0.012))), quad, areaFraction }
}

// ── Homography ───────────────────────────────────────────────────────────

export type Mat3 = number[] // row-major 3×3

/** Homography H with H·src[i] ∝ dst[i] (4-point DLT, h33 = 1). */
export function homography(src: Point[], dst: Point[]): Mat3 | null {
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]
    const { x: u, y: v } = dst[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  }
  // Gaussian elimination
  const n = 8
  const M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const h = M.map((r, i) => r[n] / r[i])
  return [...h, 1]
}

export function applyH(H: Mat3, p: Point): Point {
  const w = H[6] * p.x + H[7] * p.y + H[8]
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w }
}

const COMMON_RATIOS = [Math.SQRT2, 11 / 8.5, 1, 4 / 3, 3 / 2, 7 / 5]

/**
 * Estimate the true width/height ratio of the rectangle imaged as `q`
 * (TL, TR, BR, BL) in an image of size w×h. Falls back to the mean side
 * lengths when the focal length is not recoverable (near-frontal views).
 */
export function estimateAspect(q: Quad, w: number, h: number): number {
  const u0 = w / 2,
    v0 = h / 2
  // Zhang & He use m1=(0,0), m2=(w,0), m3=(0,h), m4=(w,h)
  const m1 = [q[0].x - u0, q[0].y - v0, 1]
  const m2 = [q[1].x - u0, q[1].y - v0, 1]
  const m3 = [q[3].x - u0, q[3].y - v0, 1]
  const m4 = [q[2].x - u0, q[2].y - v0, 1]
  const cr = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const k2 = dot(cr(m1, m4), m3) / dot(cr(m2, m4), m3)
  const k3 = dot(cr(m1, m4), m2) / dot(cr(m3, m4), m2)
  const n2 = m2.map((v, i) => k2 * v - m1[i])
  const n3 = m3.map((v, i) => k3 * v - m1[i])
  const sideRatio = () => {
    const top = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y)
    const bottom = Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)
    const left = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y)
    const right = Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)
    return (top + bottom) / (left + right)
  }
  const ratioFor = (f2: number) => Math.sqrt(((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2))
  const denom = n2[2] * n3[2]
  const f2 = Math.abs(denom) > 1e-6 ? -(n2[0] * n3[0] + n2[1] * n3[1]) / denom : -1
  const diag = Math.hypot(w, h)
  const fEst = f2 > 0 ? Math.sqrt(f2) : -1
  // Accept plausible phone-camera focal lengths only (≈ 0.5–3 × image diagonal)
  if (fEst > 0.5 * diag && fEst < 3 * diag) {
    const ratio = ratioFor(f2)
    // Snap to standard paper formats when very close (removes small estimation noise).
    for (const r of COMMON_RATIOS) for (const cand of [r, 1 / r]) if (Math.abs(ratio / cand - 1) < 0.03) return cand
    return ratio
  }
  // Degenerate case (one pair of sheet edges parallel in the image — e.g. the
  // camera is only tilted forward): the focal length can't be recovered. Assume a
  // typical phone main camera (≈26 mm equivalent, f ≈ 0.6 × diagonal) and, if a
  // standard paper format (A-series or Letter) is consistent with any focal
  // length between 0.5× (ultra-wide-ish) and 1.25× (2× zoom) the diagonal, use it.
  if (Math.abs(n2[2]) + Math.abs(n3[2]) < 1e-9) return sideRatio()
  const guess = ratioFor((0.6 * diag) ** 2)
  const lo = Math.min(ratioFor((0.5 * diag) ** 2), ratioFor((1.25 * diag) ** 2))
  const hi = Math.max(ratioFor((0.5 * diag) ** 2), ratioFor((1.25 * diag) ** 2))
  let best = guess
  let bestErr = Infinity
  for (const r of [Math.SQRT2, 11 / 8.5]) {
    for (const cand of [r, 1 / r]) {
      const err = Math.abs(Math.log(cand / guess))
      if (cand >= lo && cand <= hi && err < bestErr) {
        best = cand
        bestErr = err
      }
    }
  }
  return best
}

/** Warp the paper quad to a front-on rectangle. */
export function rectify(img: RGBAImage, q: Quad, aspect: number, maxDim = 1000): RGBAImage {
  const top = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y)
  const bottom = Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)
  const left = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y)
  const right = Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)
  let W = Math.max(top, bottom)
  let H = W / aspect
  const altH = Math.max(left, right)
  if (altH > H) {
    H = altH
    W = H * aspect
  }
  const s = Math.min(1, maxDim / Math.max(W, H))
  W = Math.round(W * s)
  H = Math.round(H * s)
  const Hinv = homography(
    [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: H },
      { x: 0, y: H },
    ],
    q,
  )
  const out = new Uint8ClampedArray(W * H * 4)
  if (!Hinv) return { width: W, height: H, data: out }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = applyH(Hinv, { x: x + 0.5, y: y + 0.5 })
      const sx = p.x - 0.5,
        sy = p.y - 0.5
      const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(sx)))
      const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(sy)))
      const x1 = Math.min(img.width - 1, x0 + 1),
        y1 = Math.min(img.height - 1, y0 + 1)
      const fx = Math.max(0, Math.min(1, sx - x0)),
        fy = Math.max(0, Math.min(1, sy - y0))
      const o = (y * W + x) * 4
      for (let c = 0; c < 4; c++) {
        const a = img.data[(y0 * img.width + x0) * 4 + c]
        const b = img.data[(y0 * img.width + x1) * 4 + c]
        const cc = img.data[(y1 * img.width + x0) * 4 + c]
        const d = img.data[(y1 * img.width + x1) * 4 + c]
        out[o + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy
      }
    }
  return { width: W, height: H, data: out }
}

// ── Whiteboard frame ─────────────────────────────────────────────────────

/**
 * Reduce a convex polygon to at most `max` vertices by repeatedly dropping the
 * vertex whose removal loses the least area. Unlike picking every k-th
 * vertex, this never drops a real corner in favour of points along an edge.
 */
function simplifyHull(hull: Point[], max: number): Point[] {
  const h = [...hull]
  while (h.length > max) {
    let bi = 0,
      ba = Infinity
    for (let i = 0; i < h.length; i++) {
      const a = triArea(h[(i - 1 + h.length) % h.length], h[i], h[(i + 1) % h.length])
      if (a < ba) {
        ba = a
        bi = i
      }
    }
    h.splice(bi, 1)
  }
  return h
}

function insideQuad(q: Quad, p: Point): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const c = cross(q[i], q[(i + 1) % 4], p)
    if (c === 0) continue
    const s = Math.sign(c)
    if (sign && s !== sign) return false
    sign = s
  }
  return true
}

/**
 * Find a whiteboard by its frame. On a whiteboard photo the "paper" test
 * usually fails: the wall is as bright as the board, or the board fills the
 * picture. But the frame shows up in the ink mask as a thick dark border
 * around a bright quadrilateral. We look for a large region free of ink that
 * does not touch the photo edge, is shaped like a quadrilateral, contains the
 * drawn circle, and is enclosed by a border at least `minThickness` px thick
 * (several times a marker stroke, so a box drawn on the board doesn't count).
 *
 * Returns the inner edge of the frame (TL, TR, BR, BL) or null.
 */
export function detectFramedBoard(ink: BinaryImage, minThickness: number, circle: { cx: number; cy: number; r: number }): Quad | null {
  const { width: w, height: h } = ink
  const free: BinaryImage = { width: w, height: h, data: new Uint8Array(w * h) }
  for (let i = 0; i < free.data.length; i++) free.data[i] = ink.data[i] ? 0 : 1
  const { labels, comps } = components(free, Math.round(w * h * 0.1))
  comps.sort((a, b) => b.area - a.area)
  for (const comp of comps) {
    if (comp.minX === 0 || comp.minY === 0 || comp.maxX === w - 1 || comp.maxY === h - 1) continue
    const boundary: Point[] = []
    for (const p of comp.pixels) {
      const x = p % w
      const y = (p - x) / w
      if (labels[p - 1] !== comp.label || labels[p + 1] !== comp.label || labels[p - w] !== comp.label || labels[p + w] !== comp.label) boundary.push({ x: x + 0.5, y: y + 0.5 })
    }
    const hull = convexHull(boundary)
    const q = maxAreaQuad(simplifyHull(hull, 48))
    if (!q) continue
    const quad = orderQuad(q)
    const qa = polyAreaAbs(quad)
    const ha = polyAreaAbs(hull)
    if (qa / ha < 0.95 || comp.area / ha < 0.45 || qa < w * h * 0.15) continue
    const angles = quad.map((p, i) => {
      const a = quad[(i + 3) % 4]
      const b = quad[(i + 1) % 4]
      const v1 = { x: a.x - p.x, y: a.y - p.y }
      const v2 = { x: b.x - p.x, y: b.y - p.y }
      return (Math.acos((v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y))) * 180) / Math.PI
    })
    if (!angles.every((a) => a > 40 && a < 140)) continue
    // The circle must lie on the board.
    const k = 12
    let inside = true
    for (let i = 0; i < k && inside; i++) {
      const t = (i / k) * Math.PI * 2
      inside = insideQuad(quad, { x: circle.cx + circle.r * Math.cos(t), y: circle.cy + circle.r * Math.sin(t) })
    }
    if (!inside) continue
    // Frame thickness: walk outwards from points along each edge.
    const c = quad.reduce((a, p) => ({ x: a.x + p.x / 4, y: a.y + p.y / 4 }), { x: 0, y: 0 })
    const maxWalk = Math.min(w, h) * 0.1
    const thick: number[] = []
    for (let e = 0; e < 4; e++) {
      const a = quad[e],
        b = quad[(e + 1) % 4]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      let nx = -(b.y - a.y) / len,
        ny = (b.x - a.x) / len
      const mx = (a.x + b.x) / 2,
        my = (a.y + b.y) / 2
      if (nx * (mx - c.x) + ny * (my - c.y) < 0) {
        nx = -nx
        ny = -ny
      }
      for (let s = 1; s < 20; s++) {
        const t = s / 20
        const px = a.x + (b.x - a.x) * t,
          py = a.y + (b.y - a.y) * t
        let d = 0
        let run = 0
        let started = false
        for (; d < maxWalk; d++) {
          const x = Math.round(px + nx * d),
            y = Math.round(py + ny * d)
          if (x < 0 || y < 0 || x >= w || y >= h) break
          const on = ink.data[y * w + x] === 1
          if (on) {
            started = true
            run++
          } else if (started) break
          else if (d > 4) break
        }
        thick.push(run)
      }
    }
    thick.sort((a, b) => a - b)
    const med = thick[thick.length >> 1]
    const solid = thick.filter((t) => t >= minThickness * 0.6).length / thick.length
    if (med >= minThickness && solid >= 0.75) return quad
  }
  return null
}
