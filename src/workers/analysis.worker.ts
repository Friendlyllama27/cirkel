/// <reference lib="webworker" />
import { analyzeImage } from '../lib/pipeline'
import type { DetectOptions } from '../lib/vision/circleDetector'

export interface WorkerRequest {
  id: number
  width: number
  height: number
  buffer: ArrayBuffer
  options: DetectOptions
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, width, height, buffer, options } = e.data
  try {
    const result = analyzeImage({ width, height, data: new Uint8ClampedArray(buffer) }, options)
    const image = result.ok ? result.detection.image : result.image
    const transfer = image ? [image.data.buffer as ArrayBuffer] : []
    ;(self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, result }, transfer)
  } catch (err) {
    ;(self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, error: String(err) })
  }
}
