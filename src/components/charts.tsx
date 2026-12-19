import { useEffect, useState } from 'react'
import { COLORS, DEVIATION_BANDS, deviationColor, scoreColor } from '../lib/render'

/** Animated score ring with count-up. */
export function ScoreDial({ score, size = 220, animate = true }: { score: number; size?: number; animate?: boolean }) {
  const [shown, setShown] = useState(animate ? 0 : score)
  useEffect(() => {
    if (!animate) return setShown(score)
    let raf = 0
    const start = performance.now()
    const dur = 1400
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur)
      const e = 1 - Math.pow(1 - k, 4)
      setShown(score * e)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [score, animate])
  const stroke = size * 0.07
  const r = (size - stroke) / 2
  const C = 2 * Math.PI * r
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-line" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={scoreColor(score)} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(C * shown) / 100} ${C}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="tabular font-display font-semibold tracking-tighter" style={{ fontSize: size * 0.27, lineHeight: 1 }}>
          {shown.toFixed(1)}
        </span>
        <span className="mt-1 text-xs font-medium uppercase tracking-widest text-mute">av 100</span>
      </div>
    </div>
  )
}

export interface ProfilePoint {
  theta: number
  dev: number | null
}

/**
 * Polar deviation diagram: dashed ideal circle and the measured outline,
 * coloured by local deviation, with adjustable exaggeration.
 */
export function DeviationPlot({ profile, exaggerate, size = 320, compare }: { profile: ProfilePoint[]; exaggerate: number; size?: number; compare?: ProfilePoint[] | null }) {
  const c = size / 2
  const R = size * 0.34
  const pt = (theta: number, dev: number) => {
    const rr = R * (1 + (dev / 100) * exaggerate)
    return [c + rr * Math.cos(theta), c + rr * Math.sin(theta)]
  }
  const segs: { d: string; color: string }[] = []
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i]
    const b = profile[(i + 1) % profile.length]
    if (a.dev === null || b.dev === null) continue
    const [x1, y1] = pt(a.theta, a.dev)
    const [x2, y2] = pt(b.theta, b.dev)
    segs.push({ d: `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`, color: deviationColor(Math.abs(a.dev)) })
  }
  const comparePath = compare
    ? compare
        .filter((p) => p.dev !== null)
        .map((p, i) => {
          const [x, y] = pt(p.theta, p.dev as number)
          return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
        })
        .join('') + 'Z'
    : null
  // band rings (± yellow threshold)
  const band = (k: number) => R * (1 + (k / 100) * exaggerate)
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full" role="img" aria-label="Avvikelse från den ideala cirkeln">
      <circle
        cx={c}
        cy={c}
        r={band(DEVIATION_BANDS.yellow)}
        fill="none"
        stroke={COLORS.yellow}
        strokeOpacity={0.18}
        strokeWidth={Math.max(0.5, band(DEVIATION_BANDS.yellow) - band(DEVIATION_BANDS.green))}
      />
      <circle
        cx={c}
        cy={c}
        r={band(-DEVIATION_BANDS.yellow)}
        fill="none"
        stroke={COLORS.yellow}
        strokeOpacity={0.18}
        strokeWidth={Math.max(0.5, band(-DEVIATION_BANDS.green) - band(-DEVIATION_BANDS.yellow))}
      />
      <circle cx={c} cy={c} r={R} fill="none" stroke={COLORS.green} strokeOpacity={0.14} strokeWidth={Math.max(1, band(DEVIATION_BANDS.green) - band(-DEVIATION_BANDS.green))} />
      {[0, 45, 90, 135].map((a) => {
        const t = (a * Math.PI) / 180
        return (
          <line
            key={a}
            x1={c - Math.cos(t) * size * 0.46}
            y1={c - Math.sin(t) * size * 0.46}
            x2={c + Math.cos(t) * size * 0.46}
            y2={c + Math.sin(t) * size * 0.46}
            stroke="#000"
            strokeOpacity={0.05}
          />
        )
      })}
      <circle cx={c} cy={c} r={R} fill="none" stroke={COLORS.ink} strokeOpacity={0.55} strokeWidth={1.2} strokeDasharray="4 4" />
      {comparePath && <path d={comparePath} fill="none" stroke={COLORS.ink} strokeOpacity={0.3} strokeWidth={1.5} />}
      {segs.map((s, i) => (
        <path key={i} d={s.d} stroke={s.color} strokeWidth={3.2} strokeLinecap="round" fill="none" />
      ))}
      <circle cx={c} cy={c} r={2.5} fill={COLORS.ink} />
    </svg>
  )
}

/** Deviation (% of R) as a function of angle, 0–360°. */
export function RadialChart({ profile, height = 160 }: { profile: ProfilePoint[]; height?: number }) {
  const W = 720
  const H = height
  const vals = profile.map((p) => p.dev).filter((v): v is number => v !== null)
  const lim = Math.max(DEVIATION_BANDS.yellow + 1, Math.ceil(Math.max(...vals.map(Math.abs), 0) + 0.5))
  const y = (v: number) => H / 2 - (v / lim) * (H / 2 - 8)
  const x = (theta: number) => (theta / (2 * Math.PI)) * W
  let d = ''
  let pen = false
  for (const p of profile) {
    if (p.dev === null) {
      pen = false
      continue
    }
    d += `${pen ? 'L' : 'M'}${x(p.theta).toFixed(1)} ${y(p.dev).toFixed(1)}`
    pen = true
  }
  return (
    <svg viewBox={`0 0 ${W} ${H + 20}`} className="h-auto w-full" role="img" aria-label="Radiell avvikelse per vinkel">
      <rect x={0} y={y(DEVIATION_BANDS.yellow)} width={W} height={y(-DEVIATION_BANDS.yellow) - y(DEVIATION_BANDS.yellow)} fill={COLORS.yellow} opacity={0.1} />
      <rect x={0} y={y(DEVIATION_BANDS.green)} width={W} height={y(-DEVIATION_BANDS.green) - y(DEVIATION_BANDS.green)} fill={COLORS.green} opacity={0.14} />
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke={COLORS.ink} strokeOpacity={0.4} strokeDasharray="4 4" />
      {[90, 180, 270].map((a) => (
        <line key={a} x1={(a / 360) * W} x2={(a / 360) * W} y1={0} y2={H} stroke="#000" strokeOpacity={0.06} />
      ))}
      <path d={d} fill="none" stroke={COLORS.ink} strokeWidth={1.8} strokeLinejoin="round" />
      {[0, 90, 180, 270, 360].map((a) => (
        <text key={a} x={(a / 360) * W} textAnchor={a === 0 ? 'start' : a === 360 ? 'end' : 'middle'} y={H + 16} fontSize={11} fill="#8a8a8e">
          {a}°
        </text>
      ))}
      <text x={4} y={12} fontSize={11} fill="#8a8a8e">
        +{lim}%
      </text>
      <text x={4} y={H - 4} fontSize={11} fill="#8a8a8e">
        −{lim}%
      </text>
    </svg>
  )
}

/** Score history line chart. */
export function ScoreHistory({ scores, height = 180 }: { scores: number[]; height?: number }) {
  const W = 720
  const H = height
  if (scores.length < 2) return <div className="flex h-32 items-center justify-center text-sm text-mute">Spela minst två omgångar för att se din utveckling.</div>
  const x = (i: number) => 20 + (i / (scores.length - 1)) * (W - 40)
  const y = (s: number) => 10 + (1 - s / 100) * (H - 20)
  const line = scores.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(s).toFixed(1)}`).join('')
  let best = -1
  const bestLine = scores
    .map((s, i) => {
      best = Math.max(best, s)
      return `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(best).toFixed(1)}`
    })
    .join('')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Poänghistorik">
      {[25, 50, 75, 100].map((g) => (
        <g key={g}>
          <line x1={20} x2={W - 20} y1={y(g)} y2={y(g)} stroke="#000" strokeOpacity={0.06} />
          <text x={W - 16} y={y(g) + 4} fontSize={11} fill="#8a8a8e">
            {g}
          </text>
        </g>
      ))}
      <path d={`${line}L${x(scores.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={COLORS.green} opacity={0.08} />
      <path d={bestLine} fill="none" stroke={COLORS.green} strokeWidth={1.5} strokeDasharray="5 4" />
      <path d={line} fill="none" stroke={COLORS.ink} strokeWidth={2.2} strokeLinejoin="round" />
      {scores.map((s, i) => (
        <circle key={i} cx={x(i)} cy={y(s)} r={scores.length > 40 ? 0 : 3.5} fill="white" stroke={scoreColor(s)} strokeWidth={2} />
      ))}
    </svg>
  )
}
