import { useCallback, useState } from 'react'
import type { Circle } from '../lib/analysis/geometry'
import { analyze, decodeImage } from '../lib/analysisClient'
import type { AnalysisSuccess } from '../lib/pipeline'
import type { RGBAImage } from '../lib/vision/imageOps'
import ImageUploader from './ImageUploader'
import ManualAdjust from './ManualAdjust'
import { Card } from './ui'

type Phase = { kind: 'upload' } | { kind: 'working'; label: string } | { kind: 'adjust'; image: RGBAImage; circle: Circle | null; message?: string }

/**
 * Upload → analyse → (optional manual adjustment) flow. Calls `onResult`
 * once a trustworthy measurement exists. Never produces a score from a
 * failed or unreliable detection.
 */
export default function AnalysisFlow({ onResult, onCancel, title }: { onResult: (r: AnalysisSuccess, retry: () => void) => void; onCancel?: () => void; title?: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'upload' })
  const [source, setSource] = useState<RGBAImage | null>(null)
  const [perspective, setPerspective] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    async (img: RGBAImage, hint: Circle | null, persp: boolean) => {
      setPhase({ kind: 'working', label: hint ? 'Measuring your circle…' : 'Finding your circle…' })
      try {
        const res = await analyze(img, { hint, perspective: persp })
        if (res.ok) {
          setPhase({ kind: 'upload' })
          onResult(res, () => setPhase({ kind: 'adjust', image: res.detection.image, circle: res.detection.searchCircle }))
        } else if (res.image) {
          setPhase({ kind: 'adjust', image: res.image, circle: res.searchCircle, message: res.message })
        } else {
          setError(res.message)
          setPhase({ kind: 'upload' })
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong while analysing the image.')
        setPhase({ kind: 'upload' })
      }
    },
    [onResult],
  )

  const onFile = useCallback(
    async (f: Blob) => {
      setError(null)
      setPhase({ kind: 'working', label: 'Reading photo…' })
      try {
        const img = await decodeImage(f)
        setSource(img)
        setPerspective(true)
        await run(img, null, true)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'This image could not be read.')
        setPhase({ kind: 'upload' })
      }
    },
    [run],
  )

  if (phase.kind === 'working') {
    return (
      <Card className="flex flex-col items-center px-6 py-20 text-center">
        <svg width="84" height="84" viewBox="0 0 84 84" className="animate-spin [animation-duration:1.4s]">
          <circle cx="42" cy="42" r="34" fill="none" stroke="#e7e5e0" strokeWidth="6" />
          <path d="M42 8a34 34 0 0 1 34 34" fill="none" stroke="#1c1c1e" strokeWidth="6" strokeLinecap="round" />
        </svg>
        <p className="mt-6 font-display text-lg font-semibold">{phase.label}</p>
        <p className="mt-1 text-sm text-mute">Detecting the paper, the stroke and 720 radii. All on your device.</p>
      </Card>
    )
  }

  if (phase.kind === 'adjust' && source) {
    return (
      <ManualAdjust
        image={phase.image}
        initial={phase.circle}
        message={phase.message}
        perspective={perspective}
        onPerspective={(v) => {
          setPerspective(v)
          // The working image changes with this setting, so start a fresh automatic detection.
          run(source, null, v)
        }}
        onCancel={() => {
          setPhase({ kind: 'upload' })
          onCancel?.()
        }}
        onSubmit={(c) => run(source, c, perspective)}
      />
    )
  }

  return (
    <div>
      {error && <div className="mb-4 rounded-2xl bg-bad/10 px-4 py-3 text-sm font-medium text-bad">{error}</div>}
      <ImageUploader onFile={onFile} title={title} />
    </div>
  )
}
