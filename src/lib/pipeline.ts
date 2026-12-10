/**
 * End-to-end analysis: image → detection → measurements → score.
 * Runs inside a Web Worker in the app (see analysis.worker.ts) and directly in tests.
 */
import { analyzeContour, type CircleMeasurements } from './analysis/circleAnalyzer'
import { calculateScore, type ScoreBreakdown } from './analysis/scoreCalculator'
import { type DetectOptions, type DetectionSuccess, detectCircle } from './vision/circleDetector'
import type { RGBAImage } from './vision/imageOps'
import type { Circle } from './analysis/geometry'

export const MIN_CONFIDENCE = 0.35

export interface AnalysisSuccess {
  ok: true
  detection: DetectionSuccess
  measurements: CircleMeasurements
  score: ScoreBreakdown
}

export interface AnalysisFailure {
  ok: false
  message: string
  reason: string
  image: RGBAImage | null
  searchCircle: Circle | null
}

export type AnalysisResult = AnalysisSuccess | AnalysisFailure

export function analyzeImage(img: RGBAImage, opts: DetectOptions = {}): AnalysisResult {
  const det = detectCircle(img, opts)
  if (!det.ok) return { ok: false, message: det.message, reason: det.reason, image: det.image, searchCircle: det.searchCircle }
  const m = analyzeContour(det.polylines, det.closed)
  if (!m) return { ok: false, reason: 'no-circle', message: 'The outline could not be measured. Please try another photo.', image: det.image, searchCircle: det.searchCircle }
  if (det.confidence < MIN_CONFIDENCE && !opts.hint) {
    return {
      ok: false,
      reason: 'low-confidence',
      message: 'We are not confident we found your circle. Adjust the guide circle over your drawing, or upload a clearer photo.',
      image: det.image,
      searchCircle: det.searchCircle,
    }
  }
  return { ok: true, detection: det, measurements: m, score: calculateScore(m) }
}
