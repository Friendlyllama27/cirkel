/**
 * Synthetic whiteboard photos for detector tests: a glossy white board in an
 * aluminium frame on a wall, photographed with a phone. Adds the things that
 * make real whiteboard photos hard: specular glare from ceiling lights and
 * windows, a slightly gray/blue board, faint "ghost" marker left after wiping,
 * smudges, other drawings, a streaky marker stroke, and a frame that is only
 * partly in the picture.
 */
import type { Point } from '../../src/lib/analysis/geometry'
import type { RGBAImage } from '../../src/lib/vision/imageOps'
import { applyH, homography } from '../../src/lib/vision/paper'
import { type Stroke, renderPaper, rng } from './render'

export interface Glare {
  /** Center in photo coordinates. */
  x: number
  y: number
  /** Semi-axes in photo pixels. */
  rx: number
  ry: number
  angle?: number
  /** Peak brightness added (0..1 of full white). */
  strength: number
  /**
   * Edge sharpness: 1 = soft Gaussian; higher values give the hard-edged,
   * flat-topped (superellipse) reflection of a lamp or a fluorescent panel.
   */
  sharpness?: number
}

export interface WhiteboardSpec {
  /** Board writing surface size in board units (≈ px at frontal 1:1). */
  boardWidth: number
  boardHeight: number
  /** Marker strokes drawn on the board, in board coordinates. */
  strokes: Stroke[]
  /** Faint leftover marker after wiping (board coordinates). */
  ghosts?: Stroke[]
  /** How dark the ghosts are (default 0.22: a quick wipe leaves a faint gray trace). */
  ghostStrength?: number
  /** Soft gray smudges: center, radius, darkness (board coordinates). */
  smudges?: { x: number; y: number; r: number; darkness: number }[]
  /** Frame width in board units (default 3% of the short side). */
  frame?: number
  /** Output photo size. */
  width: number
  height: number
  /**
   * Where the *board surface* corners land in the photo (TL, TR, BR, BL).
   * They may lie outside the photo, so only part of the board/frame is visible.
   */
  corners: Point[]
  glare?: Glare[]
  /** Multiplicative lighting over photo coordinates. */
  lighting?: (x: number, y: number) => number
  noise?: number
  seed?: number
  /** Wall color around the board (default a beige wall). */
  wall?: [number, number, number]
  /** Exposure multiplier for the whole photo (phones often expose a white board as light gray). */
  exposure?: number
}

const BOARD: [number, number, number] = [232, 236, 240]
const FRAME_OUTER: [number, number, number] = [150, 152, 156]
const FRAME_LIP: [number, number, number] = [205, 207, 210]
const FRAME_SHADOW: [number, number, number] = [95, 96, 100]
const WALL: [number, number, number] = [196, 186, 170]
const MARKER: [number, number, number] = [22, 22, 26]

export function photographWhiteboard(spec: WhiteboardSpec): RGBAImage {
  const { boardWidth: BW, boardHeight: BH, width, height } = spec
  const F = spec.frame ?? Math.round(Math.min(BW, BH) * 0.03)
  const ink = renderPaper({ width: BW, height: BH, strokes: spec.strokes })
  const ghost = renderPaper({ width: BW, height: BH, strokes: spec.ghosts ?? [] })
  const Hinv = homography(spec.corners, [
    { x: 0, y: 0 },
    { x: BW, y: 0 },
    { x: BW, y: BH },
    { x: 0, y: BH },
  ])!
  const rand = rng(spec.seed ?? 1)
  const data = new Uint8ClampedArray(width * height * 4)
  const smudges = spec.smudges ?? []
  const sceneColor = (bx: number, by: number): [number, number, number] => {
    if (bx >= 0 && by >= 0 && bx < BW && by < BH) {
      const i = Math.floor(by) * BW + Math.floor(bx)
      let c = ink[i]
      let g = ghost[i] * (spec.ghostStrength ?? 0.22)
      for (const s of smudges) {
        const d2 = ((bx - s.x) ** 2 + (by - s.y) ** 2) / (s.r * s.r)
        if (d2 < 4) g = Math.max(g, s.darkness * Math.exp(-d2 * 1.5))
      }
      const base = BOARD.map((v) => v * (1 - g) + 120 * g) as [number, number, number]
      return base.map((v, k) => v * (1 - c) + MARKER[k] * c) as [number, number, number]
    }
    // Frame: shadow line right next to the board, a bright lip, then the anodised face.
    const dx = bx < 0 ? -bx : bx >= BW ? bx - BW : 0
    const dy = by < 0 ? -by : by >= BH ? by - BH : 0
    const d = Math.max(dx, dy)
    if (d < F) {
      if (d < F * 0.15) return FRAME_SHADOW
      if (d < F * 0.35) return FRAME_LIP
      return FRAME_OUTER
    }
    return spec.wall ?? WALL
  }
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
        const c = sceneColor(p.x, p.y)
        r += c[0]
        g += c[1]
        b += c[2]
      }
      const L = (spec.lighting ? spec.lighting(x, y) : 1) * (spec.exposure ?? 1)
      let add = 0
      for (const gl of spec.glare ?? []) {
        const a = gl.angle ?? 0
        const ux = (x - gl.x) * Math.cos(a) + (y - gl.y) * Math.sin(a)
        const uy = -(x - gl.x) * Math.sin(a) + (y - gl.y) * Math.cos(a)
        const p = gl.sharpness ?? 1
        add += gl.strength * 255 * Math.exp(-(Math.abs(ux / gl.rx) ** (2 * p) + Math.abs(uy / gl.ry) ** (2 * p)))
      }
      const n = spec.noise ?? 0
      const o = (y * width + x) * 4
      // Glare is a specular reflection: it brightens the ink too (washes it out).
      data[o] = (r / 4) * L + add + (rand() - 0.5) * n
      data[o + 1] = (g / 4) * L + add + (rand() - 0.5) * n
      data[o + 2] = (b / 4) * L + add + (rand() - 0.5) * n
      data[o + 3] = 255
    }
  return { width, height, data }
}

/** Whiteboard marker: thick, slightly streaky (darkness varies along the stroke). */
export function markerStroke(points: Point[], width: number, seed = 1, closed = false): Stroke {
  const rand = rng(seed)
  const phase = rand() * 10
  return {
    points,
    closed,
    width: (t: number) => width * (0.85 + 0.15 * Math.sin(t * 37 + phase)),
    darkness: 0.92,
  }
}

/**
 * Corners for a frontal photo of a board: board point (x, y) lands at
 * (ox + s·x, oy + s·y). A uniform scale keeps circles round; offsets/scales
 * that push the board past the photo edges crop it.
 */
export function frontalCorners(bw: number, bh: number, s: number, ox: number, oy: number): Point[] {
  return [
    { x: ox, y: oy },
    { x: ox + s * bw, y: oy },
    { x: ox + s * bw, y: oy + s * bh },
    { x: ox, y: oy + s * bh },
  ]
}
