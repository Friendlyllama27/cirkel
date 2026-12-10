/**
 * Low-level geometry helpers used by the circle analyzer and detector.
 * Everything here is pure and deterministic so it can be unit-tested.
 */

export interface Point {
  x: number
  y: number
}

export interface Circle {
  cx: number
  cy: number
  r: number
}

/** Solve the linear system A·x = b (A is n×n, row-major) with partial pivoting. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let piv = col
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r
    if (Math.abs(M[piv][col]) < 1e-12) return null
    ;[M[col], M[piv]] = [M[piv], M[col]]
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = M[r][col] / M[col][col]
      if (f === 0) continue
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

/**
 * Algebraic (Kåsa) least-squares circle fit. Fast and closed-form; used as
 * the starting point for the geometric fit.
 * Minimises Σ (x² + y² + D·x + E·y + F)².
 */
export function fitCircleAlgebraic(points: Point[]): Circle | null {
  if (points.length < 3) return null
  // Center the data for numerical stability.
  let mx = 0
  let my = 0
  for (const p of points) {
    mx += p.x
    my += p.y
  }
  mx /= points.length
  my /= points.length
  let Sxx = 0,
    Sxy = 0,
    Syy = 0,
    Sx = 0,
    Sy = 0,
    Sxz = 0,
    Syz = 0,
    Sz = 0
  for (const p of points) {
    const x = p.x - mx
    const y = p.y - my
    const z = x * x + y * y
    Sxx += x * x
    Sxy += x * y
    Syy += y * y
    Sx += x
    Sy += y
    Sxz += x * z
    Syz += y * z
    Sz += z
  }
  const n = points.length
  const sol = solveLinear(
    [
      [Sxx, Sxy, Sx],
      [Sxy, Syy, Sy],
      [Sx, Sy, n],
    ],
    [-Sxz, -Syz, -Sz],
  )
  if (!sol) return null
  const [D, E, F] = sol
  const cx = -D / 2
  const cy = -E / 2
  const r2 = cx * cx + cy * cy - F
  if (!(r2 > 0)) return null
  return { cx: cx + mx, cy: cy + my, r: Math.sqrt(r2) }
}

/**
 * Geometric least-squares circle fit (minimises Σ (‖pᵢ − c‖ − r)²) with
 * Levenberg–Marquardt, initialised by the algebraic fit. This is the
 * "optimal center" in the least-squares sense required by the scoring model.
 */
export function fitCircleGeometric(points: Point[], init?: Circle | null): Circle | null {
  let c = init ?? fitCircleAlgebraic(points)
  if (!c) return null
  let { cx, cy, r } = c
  let lambda = 1e-3
  const cost = (ax: number, ay: number, ar: number) => {
    let s = 0
    for (const p of points) {
      const d = Math.hypot(p.x - ax, p.y - ay) - ar
      s += d * d
    }
    return s
  }
  let current = cost(cx, cy, r)
  for (let iter = 0; iter < 100; iter++) {
    // Build JᵀJ and Jᵀres
    let a11 = 0,
      a12 = 0,
      a13 = 0,
      a22 = 0,
      a23 = 0,
      a33 = 0
    let g1 = 0,
      g2 = 0,
      g3 = 0
    for (const p of points) {
      const dx = p.x - cx
      const dy = p.y - cy
      const dist = Math.hypot(dx, dy) || 1e-12
      const res = dist - r
      const j1 = -dx / dist
      const j2 = -dy / dist
      const j3 = -1
      a11 += j1 * j1
      a12 += j1 * j2
      a13 += j1 * j3
      a22 += j2 * j2
      a23 += j2 * j3
      a33 += j3 * j3
      g1 += j1 * res
      g2 += j2 * res
      g3 += j3 * res
    }
    let improved = false
    for (let tries = 0; tries < 10; tries++) {
      const step = solveLinear(
        [
          [a11 * (1 + lambda), a12, a13],
          [a12, a22 * (1 + lambda), a23],
          [a13, a23, a33 * (1 + lambda)],
        ],
        [-g1, -g2, -g3],
      )
      if (!step) break
      const nx = cx + step[0]
      const ny = cy + step[1]
      const nr = r + step[2]
      const nc = cost(nx, ny, nr)
      if (nc <= current) {
        const delta = Math.abs(step[0]) + Math.abs(step[1]) + Math.abs(step[2])
        cx = nx
        cy = ny
        r = nr
        current = nc
        lambda = Math.max(lambda / 10, 1e-9)
        improved = true
        if (delta < 1e-9 * Math.max(1, r)) return { cx, cy, r }
        break
      }
      lambda *= 10
    }
    if (!improved) break
  }
  return r > 0 ? { cx, cy, r } : null
}

/** Signed area of a closed polygon (shoelace). Positive for counter-clockwise in a y-up frame. */
export function polygonArea(pts: Point[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

export function polygonPerimeter(pts: Point[]): number {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    s += Math.hypot(q.x - p.x, q.y - p.y)
  }
  return s
}

/**
 * Second-moment ("equivalent") ellipse of a closed polygon region, computed
 * exactly with Green's theorem. For a true ellipse this returns its exact
 * semi-axes, so it is a clean way to measure ovalness.
 */
export function momentEllipse(pts: Point[]): { a: number; b: number; angle: number; cx: number; cy: number } | null {
  let A = 0,
    Cx = 0,
    Cy = 0,
    Ixx = 0,
    Iyy = 0,
    Ixy = 0
  for (let i = 0; i < pts.length; i++) {
    const { x: x0, y: y0 } = pts[i]
    const { x: x1, y: y1 } = pts[(i + 1) % pts.length]
    const cr = x0 * y1 - x1 * y0
    A += cr
    Cx += (x0 + x1) * cr
    Cy += (y0 + y1) * cr
    Ixx += (y0 * y0 + y0 * y1 + y1 * y1) * cr // ∫ y² dA
    Iyy += (x0 * x0 + x0 * x1 + x1 * x1) * cr // ∫ x² dA
    Ixy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * cr // ∫ xy dA
  }
  A /= 2
  if (Math.abs(A) < 1e-9) return null
  Cx /= 6 * A
  Cy /= 6 * A
  const myy = Ixx / 12 / A - Cy * Cy
  const mxx = Iyy / 12 / A - Cx * Cx
  const mxy = Ixy / 24 / A - Cx * Cy
  const tr = mxx + myy
  const det = mxx * myy - mxy * mxy
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det))
  const l1 = tr / 2 + disc
  const l2 = Math.max(0, tr / 2 - disc)
  // For a filled ellipse with semi-axes a, b: variance along axes = a²/4, b²/4
  const a = 2 * Math.sqrt(l1)
  const b = 2 * Math.sqrt(l2)
  const angle = 0.5 * Math.atan2(2 * mxy, mxx - myy)
  return { a, b, angle, cx: Cx, cy: Cy }
}

/**
 * Least-squares fit of a truncated Fourier series
 *   f(θ) ≈ c₀ + Σₖ (aₖ cos kθ + bₖ sin kθ),  k = 1..K
 * to (possibly gappy) samples. Returns coefficients [c0, a1, b1, a2, b2, ...].
 */
export function fitHarmonics(theta: number[], values: number[], K: number): number[] | null {
  const m = 1 + 2 * K
  const AtA: number[][] = Array.from({ length: m }, () => new Array(m).fill(0))
  const Atb = new Array(m).fill(0)
  const row = new Array(m)
  for (let i = 0; i < theta.length; i++) {
    row[0] = 1
    for (let k = 1; k <= K; k++) {
      row[2 * k - 1] = Math.cos(k * theta[i])
      row[2 * k] = Math.sin(k * theta[i])
    }
    for (let a = 0; a < m; a++) {
      Atb[a] += row[a] * values[i]
      for (let b = a; b < m; b++) AtA[a][b] += row[a] * row[b]
    }
  }
  for (let a = 0; a < m; a++) for (let b = 0; b < a; b++) AtA[a][b] = AtA[b][a]
  return solveLinear(AtA, Atb)
}

export function evalHarmonics(coef: number[], theta: number, fromK = 0, toK = Infinity): number {
  let v = fromK === 0 ? coef[0] : 0
  const K = (coef.length - 1) / 2
  for (let k = Math.max(1, fromK); k <= Math.min(K, toK); k++) {
    v += coef[2 * k - 1] * Math.cos(k * theta) + coef[2 * k] * Math.sin(k * theta)
  }
  return v
}

export const TAU = Math.PI * 2

export function normAngle(a: number): number {
  a %= TAU
  return a < 0 ? a + TAU : a
}
