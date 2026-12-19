/**
 * ScoreCalculator — maps measurements to a 0–100 score.
 *
 * ── Model ────────────────────────────────────────────────────────────────
 *
 * 1. Effective deviation D (percent of mean radius):
 *
 *        D = √( RMS² + (k_E · E)² + (k_H · H)² )
 *
 *    • RMS — normalised RMS radial deviation, the primary metric. It is the
 *      standard deviation of r(θ) divided by R, so it is dimensionless and
 *      therefore independent of the circle's size and the photo's resolution.
 *    • E — ellipticity 100·(a−b)/a. An oval is a *systematic* error that the
 *      eye picks up much more readily than the same RMS spread as random
 *      wobble, so it gets an extra term. For a pure ellipse the RMS part is
 *      ≈ E/(2√2), so choosing k_E = 1/(2√2) ≈ 0.354 exactly doubles the
 *      ellipse's error energy: ovalness weighs √2× as much as wobble of the
 *      same RMS.
 *    • H — high-frequency roughness (energy above the 8th harmonic): jagged,
 *      shaky lines and sharp corners. k_H = 1 likewise doubles its energy
 *      (it is already part of RMS), so the two visible defects are weighted
 *      consistently.
 *    Independent error sources add in quadrature (root-sum-square), which is
 *    why the terms are combined that way rather than summed.
 *
 * 2. Shape score — a log-logistic curve:
 *
 *        S(D) = 100 / (1 + (D / D₅₀)²),   D₅₀ = 4 %
 *
 *    Properties: S(0) = 100 (a mathematically perfect circle scores exactly
 *    100); strictly decreasing; flat at the top (S'(0) = 0) so that sub-pixel
 *    measurement noise (≈0.05–0.2 %) costs essentially nothing; a long tail
 *    so poor circles still get distinguishable non-zero scores. D₅₀ is the
 *    deviation that halves the score; a 0.92 axis-ratio oval (clearly "not
 *    round" to most people) lands there.
 *    Reference points: D=1 % → 94, 2 % → 80, 3 % → 64, 4 % → 50, 6 % → 31.
 *
 * 3. Completeness factor — missing arc cannot be measured, so it must not be
 *    rewarded:
 *
 *        F = exp( −max(0, m − m₀) / m_s ),   m₀ = 0.02, m_s = 0.15
 *
 *    m = missing fraction of the circumference. A 2 % (7°) tolerance covers the
 *    usual pen-lift where the stroke closes; beyond that, every further 15 %
 *    missing divides the score by e. A half circle therefore scores ≤ 4 % of
 *    its shape score, and the detector refuses anything below 50 % coverage.
 *
 *    Final score = S(D) · F, reported with one decimal.
 */
import type { CircleMeasurements } from './circleAnalyzer'

export const SCORE_PARAMS = {
  D50: 4,
  kE: 1 / (2 * Math.SQRT2),
  kH: 1,
  missingTolerance: 0.02,
  missingScale: 0.15,
} as const

export type Rating = 'Excellent' | 'Great' | 'Good' | 'Average' | 'Poor'

export interface ScoreBreakdown {
  score: number
  rating: Rating
  effectiveDeviationPct: number
  shapeScore: number
  completenessFactor: number
  /** How many points each issue costs, for the explanation panel. */
  penalties: { label: string; points: number }[]
}

export function shapeScore(D: number): number {
  return 100 / (1 + (D / SCORE_PARAMS.D50) ** 2)
}

export function completenessFactor(completeness: number): number {
  const missing = Math.max(0, 1 - completeness)
  return Math.exp(-Math.max(0, missing - SCORE_PARAMS.missingTolerance) / SCORE_PARAMS.missingScale)
}

export function effectiveDeviation(rmsPct: number, ellipticityPct: number, roughnessPct: number): number {
  const { kE, kH } = SCORE_PARAMS
  return Math.sqrt(rmsPct ** 2 + (kE * ellipticityPct) ** 2 + (kH * roughnessPct) ** 2)
}

export function ratingFor(score: number): Rating {
  if (score >= 90) return 'Excellent'
  if (score >= 75) return 'Great'
  if (score >= 60) return 'Good'
  if (score >= 40) return 'Average'
  return 'Poor'
}

/** Swedish display names. The English keys are what is stored. */
export const RATING_LABEL: Record<Rating, string> = {
  Excellent: 'Utmärkt',
  Great: 'Mycket bra',
  Good: 'Bra',
  Average: 'Medel',
  Poor: 'Svag',
}

export const ratingLabel = (r: string) => RATING_LABEL[r as Rating] ?? r

export function calculateScore(m: Pick<CircleMeasurements, 'rmsDeviationPct' | 'ellipticityPct' | 'roughnessPct' | 'completeness'>): ScoreBreakdown {
  const D = effectiveDeviation(m.rmsDeviationPct, m.ellipticityPct, m.roughnessPct)
  const S = shapeScore(D)
  const F = completenessFactor(m.completeness)
  const score = Math.round(S * F * 10) / 10

  // Attribute lost points to each term (marginal contribution, normalised to total loss).
  const total = 100 - S * F
  const onlyRms = 100 - shapeScore(m.rmsDeviationPct)
  const withE = 100 - shapeScore(effectiveDeviation(m.rmsDeviationPct, m.ellipticityPct, 0))
  const lossShape = 100 - S
  const lossComplete = total - lossShape
  const penalties = [
    { label: 'Radiell avvikelse', points: onlyRms },
    { label: 'Oval form', points: withE - onlyRms },
    { label: 'Taggig linje', points: lossShape - withE },
    { label: 'Ofullständig kontur', points: lossComplete },
  ].map((p) => ({ ...p, points: Math.max(0, Math.round(p.points * 10) / 10) }))

  return { score, rating: ratingFor(score), effectiveDeviationPct: D, shapeScore: S, completenessFactor: F, penalties }
}
