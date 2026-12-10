/**
 * Canvas drawing helpers for overlays and thumbnails.
 */
import type { CircleMeasurements } from './analysis/circleAnalyzer'
import type { RGBAImage } from './vision/imageOps'

export const COLORS = {
  green: '#1f9d63',
  yellow: '#e2a400',
  red: '#e5484d',
  ink: '#1c1c1e',
}

/** Deviation bands used everywhere in the UI (percent of mean radius). */
export const DEVIATION_BANDS = { green: 1, yellow: 3 }

export function deviationColor(absPct: number): string {
  if (absPct <= DEVIATION_BANDS.green) return COLORS.green
  if (absPct <= DEVIATION_BANDS.yellow) return COLORS.yellow
  return COLORS.red
}

export function scoreColor(score: number): string {
  if (score >= 75) return COLORS.green
  if (score >= 50) return COLORS.yellow
  return COLORS.red
}

export function imageToCanvas(img: RGBAImage): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0)
  return c
}

export interface OverlayOptions {
  ideal?: boolean
  contour?: boolean
  center?: boolean
  /** Multiply deviations to make them visible (1 = true scale). */
  exaggerate?: number
  lineWidth?: number
}

/** Draw the measured contour (coloured by deviation) and the ideal fitted circle. Coordinates are image pixels. */
export function drawOverlay(ctx: CanvasRenderingContext2D, m: CircleMeasurements, o: OverlayOptions = {}) {
  const { ideal = true, contour = true, center = true, exaggerate = 1 } = o
  const R = m.meanRadius
  const lw = o.lineWidth ?? Math.max(2, R / 60)
  const { x: cx, y: cy } = m.center
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (ideal) {
    ctx.setLineDash([lw * 2.5, lw * 2])
    ctx.lineWidth = lw * 0.8
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'
    ctx.beginPath()
    ctx.arc(cx, cy, R, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(28,28,30,0.75)'
    ctx.lineWidth = lw * 0.4
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (contour) {
    const s = m.samples
    // halo for contrast
    for (const pass of [0, 1]) {
      for (let i = 0; i < s.length; i++) {
        const a = s[i]
        const b = s[(i + 1) % s.length]
        if (a.r === null || b.r === null) continue
        const ra = R + (a.r - R) * exaggerate
        const rb = R + (b.r - R) * exaggerate
        ctx.beginPath()
        ctx.moveTo(cx + ra * Math.cos(a.theta), cy + ra * Math.sin(a.theta))
        ctx.lineTo(cx + rb * Math.cos(b.theta), cy + rb * Math.sin(b.theta))
        if (pass === 0) {
          ctx.strokeStyle = 'rgba(0,0,0,0.35)'
          ctx.lineWidth = lw * 1.8
        } else {
          ctx.strokeStyle = deviationColor(Math.abs(a.deviationPct ?? 0))
          ctx.lineWidth = lw
        }
        ctx.stroke()
      }
    }
  }
  if (center) {
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'
    ctx.lineWidth = lw * 0.6
    const k = Math.max(6, R / 25)
    ctx.beginPath()
    ctx.moveTo(cx - k, cy)
    ctx.lineTo(cx + k, cy)
    ctx.moveTo(cx, cy - k)
    ctx.lineTo(cx, cy + k)
    ctx.stroke()
  }
  ctx.restore()
}

/** Square JPEG thumbnail centred on the circle, with overlay. */
export function makeThumbnail(img: RGBAImage, m: CircleMeasurements, size = 240): string {
  const src = imageToCanvas(img)
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  const half = m.meanRadius * 1.25
  const scale = size / (2 * half)
  ctx.fillStyle = '#f2f2ef'
  ctx.fillRect(0, 0, size, size)
  ctx.setTransform(scale, 0, 0, scale, -(m.center.x - half) * scale, -(m.center.y - half) * scale)
  ctx.drawImage(src, 0, 0)
  drawOverlay(ctx, m, { center: false, lineWidth: Math.max(2, 2.2 / scale) })
  return c.toDataURL('image/jpeg', 0.72)
}

/** Profile as 360 values (one per degree) for storage and comparisons. */
export function profileDegrees(m: CircleMeasurements): (number | null)[] {
  const per = m.samples.length / 360
  return Array.from({ length: 360 }, (_, d) => {
    const v = m.samples[Math.round(d * per)]?.deviationPct
    return v === null || v === undefined ? null : Math.round(v * 100) / 100
  })
}
