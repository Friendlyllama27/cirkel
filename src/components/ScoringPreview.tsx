import { useMemo, useState } from 'react'
import { analyzeContour } from '../lib/analysis/circleAnalyzer'
import { calculateScore, ratingLabel } from '../lib/analysis/scoreCalculator'
import type { Point } from '../lib/analysis/geometry'
import { COLORS, deviationColor, scoreColor } from '../lib/render'

function Slider({ label, value, set, max }: { label: string; value: number; set: (v: number) => void; max: number }) {
  return (
    <label className="block">
      <div className="flex justify-between text-sm">
        <span className="text-ink-2">{label}</span>
        <span className="tabular text-mute">{value.toFixed(1)}%</span>
      </div>
      <input type="range" min={0} max={max} step={0.1} value={value} onChange={(e) => set(Number(e.target.value))} className="mt-2 w-full accent-ink" />
    </label>
  )
}

/**
 * Live demo of the evaluation system: a synthetic outline is generated from
 * the sliders and scored with the very same analyzer and score function used
 * for photos.
 */
export default function ScoringPreview() {
  const [wobble, setWobble] = useState(1.5)
  const [oval, setOval] = useState(3)
  const [shake, setShake] = useState(0.4)

  const { pts, m, s } = useMemo(() => {
    const R = 100
    const n = 720
    // fixed pseudo-random tremor so the demo is stable while sliding
    let seed = 12345
    const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5
    let tr = 0
    const tremor = Array.from({ length: n }, () => (tr = tr * 0.6 + rand()))
    const b = 1 - oval / 100
    const pts: Point[] = Array.from({ length: n }, (_, i) => {
      const t = (i / n) * Math.PI * 2
      const lobes = (wobble / 100) * (0.7 * Math.cos(3 * t + 0.6) + 0.5 * Math.sin(5 * t + 1.3))
      const r = R * (1 + lobes + (shake / 100) * tremor[i] * 1.6)
      return { x: 150 + r * Math.cos(t), y: 150 + r * b * Math.sin(t) }
    })
    const m = analyzeContour([pts], [true])!
    return { pts, m, s: calculateScore(m) }
  }, [wobble, oval, shake])

  const segs = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length]
    const dev =
      m.samples[Math.round((((Math.atan2(p.y - m.center.y, p.x - m.center.x) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * m.samples.length) % m.samples.length]
        ?.deviationPct ?? 0
    return { d: `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`, c: deviationColor(Math.abs(dev)) }
  })

  return (
    <div className="grid items-center gap-8 md:grid-cols-2">
      <div className="relative mx-auto w-full max-w-xs">
        <svg viewBox="0 0 300 300" className="h-auto w-full">
          <circle cx={m.center.x} cy={m.center.y} r={m.meanRadius} fill="none" stroke={COLORS.ink} strokeOpacity={0.5} strokeDasharray="4 4" />
          {segs.map((sg, i) => (
            <path key={i} d={sg.d} stroke={sg.c} strokeWidth={3.5} strokeLinecap="round" />
          ))}
          <circle cx={m.center.x} cy={m.center.y} r={2.5} fill={COLORS.ink} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="tabular font-display text-5xl font-semibold tracking-tighter" style={{ color: scoreColor(s.score) }}>
            {s.score.toFixed(1)}
          </span>
          <span className="text-xs font-medium uppercase tracking-widest text-mute">{ratingLabel(s.rating)}</span>
        </div>
      </div>
      <div>
        <div className="space-y-5">
          <Slider label="Gupp (buktningar)" value={wobble} set={setWobble} max={8} />
          <Slider label="Ovalitet" value={oval} set={setOval} max={25} />
          <Slider label="Darrig linje" value={shake} set={setShake} max={3} />
        </div>
        <div className="tabular mt-6 grid grid-cols-3 gap-3 text-center text-sm">
          <div className="rounded-2xl bg-paper p-3">
            <div className="text-xs text-mute">RMS</div>
            <div className="font-semibold">{m.rmsDeviationPct.toFixed(2)}%</div>
          </div>
          <div className="rounded-2xl bg-paper p-3">
            <div className="text-xs text-mute">Ellipticitet</div>
            <div className="font-semibold">{m.ellipticityPct.toFixed(2)}%</div>
          </div>
          <div className="rounded-2xl bg-paper p-3">
            <div className="text-xs text-mute">Cirkularitet</div>
            <div className="font-semibold">{m.circularity.toFixed(4)}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
