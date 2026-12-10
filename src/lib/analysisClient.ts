/**
 * Main-thread side of the analysis: decodes the photo, sends pixels to the
 * Web Worker (so the UI stays smooth) and returns the result.
 */
import { checkImageLimits, readImageSize } from './imageHeader'
import type { AnalysisResult } from './pipeline'
import type { DetectOptions } from './vision/circleDetector'
import type { RGBAImage } from './vision/imageOps'

export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] // HEIC only where the browser can decode it (Safari)
/** Photos are reduced to this size before analysis; the detector normalises further. */
const MAX_INPUT = 2000

export class UnsupportedImageError extends Error {}

export async function decodeImage(file: Blob): Promise<RGBAImage> {
  if (file.type && !ACCEPTED_TYPES.includes(file.type)) throw new UnsupportedImageError('Please use a JPG, PNG or WEBP image.')
  // Refuse oversized files and "decompression bombs" before decoding them.
  const head = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer())
  const limitError = checkImageLimits(file.size, readImageSize(head))
  if (limitError) throw new UnsupportedImageError(limitError)
  let source: ImageBitmap | HTMLImageElement
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    const url = URL.createObjectURL(file)
    try {
      source = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new UnsupportedImageError('This file could not be read as an image.'))
        img.src = url
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  const w0 = source.width
  const h0 = source.height
  if (!w0 || !h0) throw new UnsupportedImageError('This file could not be read as an image.')
  // Formats whose header we can't read are checked after decoding.
  const afterDecode = checkImageLimits(0, { width: w0, height: h0 })
  if (afterDecode) {
    if ('close' in source) source.close()
    throw new UnsupportedImageError(afterDecode)
  }
  const s = Math.min(1, MAX_INPUT / Math.max(w0, h0))
  const w = Math.round(w0 * s)
  const h = Math.round(h0 * s)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, w, h)
  if ('close' in source) source.close()
  const data = ctx.getImageData(0, 0, w, h)
  return { width: w, height: h, data: data.data }
}

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (r: AnalysisResult) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<{ id: number; result?: AnalysisResult; error?: string }>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if (e.data.error) p.reject(new Error(e.data.error))
    else p.resolve(e.data.result!)
  }
  worker.onerror = (e) => {
    pending.forEach((p) => p.reject(new Error(e.message || 'Analysis failed')))
    pending.clear()
    worker = null
  }
  return worker
}

/** Analyse an image. The input is copied, so the caller can keep using it. */
export function analyze(img: RGBAImage, options: DetectOptions = {}): Promise<AnalysisResult> {
  const id = nextId++
  const copy = new Uint8ClampedArray(img.data)
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ id, width: img.width, height: img.height, buffer: copy.buffer, options }, [copy.buffer])
  })
}
