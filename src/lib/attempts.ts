import type { AnalysisSuccess } from './pipeline'
import { makeThumbnail, profileDegrees } from './render'
import { uid } from './storage/localStore'
import type { Attempt } from './storage/types'

export function attemptFromResult(r: AnalysisSuccess, player: { id: string; name: string }, extra: Partial<Attempt> = {}): Attempt {
  const m = r.measurements
  let thumbnail: string | undefined
  try {
    thumbnail = makeThumbnail(r.detection.image, m)
  } catch {
    thumbnail = undefined
  }
  return {
    id: uid(),
    createdAt: new Date().toISOString(),
    playerId: player.id,
    playerName: player.name,
    mode: 'solo',
    score: r.score.score,
    rating: r.score.rating,
    metrics: {
      meanRadiusPx: m.meanRadius,
      meanAbsDeviationPct: m.meanAbsDeviationPct,
      rmsDeviationPct: m.rmsDeviationPct,
      maxDeviationPct: m.maxDeviationPct,
      stdDeviationPct: m.stdDeviationPct,
      circularity: m.circularity,
      ellipticityPct: m.ellipticityPct,
      centerStabilityPct: m.centerStabilityPct,
      completeness: m.completeness,
      largestGapDeg: m.largestGapDeg,
      wobblePct: m.wobblePct,
      roughnessPct: m.roughnessPct,
      corners: m.corners.length,
      effectiveDeviationPct: r.score.effectiveDeviationPct,
      perspectiveCorrected: r.detection.perspectiveCorrected,
    },
    profile: profileDegrees(m),
    thumbnail,
    ...extra,
  }
}
