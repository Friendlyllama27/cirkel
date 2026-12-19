import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CircleMeasurements } from '../lib/analysis/circleAnalyzer'
import { calculateScore, ratingLabel, SCORE_PARAMS } from '../lib/analysis/scoreCalculator'
import { COLORS, DEVIATION_BANDS, drawOverlay, imageToCanvas, scoreColor } from '../lib/render'
import type { Attempt } from '../lib/storage/types'
import type { RGBAImage } from '../lib/vision/imageOps'
import { DeviationPlot, RadialChart, ScoreDial, type ProfilePoint } from './charts'
import { Card, Icon, Segmented } from './ui'

const VERDICT: Record<string, string> = {
  Excellent: 'Anmärkningsvärt nära en perfekt cirkel.',
  Great: 'En väldigt rund cirkel. Bara små brister.',
  Good: 'Tydligt en cirkel, med några synliga avvikelser.',
  Average: 'Igenkännbart rund, men märkbart ojämn.',
  Poor: 'Ganska långt från rund. Övning ger färdighet!',
}

/** Photo with the detected outline and the ideal fitted circle. */
function DetectionView({ image, m }: { image: RGBAImage; m: CircleMeasurements }) {
  const [mode, setMode] = useState<'overlay' | 'original'>('overlay')
  const [zoom, setZoom] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const src = useMemo(() => imageToCanvas(image), [image])
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const pad = m.meanRadius * 1.3
    const x0 = zoom ? Math.max(0, m.center.x - pad) : 0
    const y0 = zoom ? Math.max(0, m.center.y - pad) : 0
    const x1 = zoom ? Math.min(image.width, m.center.x + pad) : image.width
    const y1 = zoom ? Math.min(image.height, m.center.y + pad) : image.height
    const w = x1 - x0
    const h = y1 - y0
    const scale = Math.min(1.5, 900 / Math.max(w, h))
    c.width = Math.round(w * scale)
    c.height = Math.round(h * scale)
    const ctx = c.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale)
    ctx.drawImage(src, 0, 0)
    if (mode === 'overlay') drawOverlay(ctx, m, { lineWidth: Math.max(2.5, 3 / scale) })
  }, [src, m, mode, zoom, image])
  return (
    <div>
      <div className="overflow-hidden rounded-2xl bg-ink/5">
        <canvas ref={canvas} className="mx-auto block h-auto max-h-[460px] w-auto max-w-full" aria-label="Hittad cirkel ovanpå din bild" />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'overlay', label: 'Hittad' },
            { value: 'original', label: 'Original' },
          ]}
        />
        <button className="text-sm font-medium text-ink-2 underline-offset-4 hover:underline" onClick={() => setZoom((z) => !z)}>
          {zoom ? 'Visa hela bilden' : 'Zooma in på cirkeln'}
        </button>
      </div>
    </div>
  )
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-mute">
      <span className="flex items-center gap-1.5">
        <i className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS.green }} />≤ {DEVIATION_BANDS.green}% fel
      </span>
      <span className="flex items-center gap-1.5">
        <i className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS.yellow }} />
        {DEVIATION_BANDS.green}–{DEVIATION_BANDS.yellow}%
      </span>
      <span className="flex items-center gap-1.5">
        <i className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS.red }} />
        &gt; {DEVIATION_BANDS.yellow}%
      </span>
      <span className="flex items-center gap-1.5">
        <i className="h-0 w-4 border-t-2 border-dashed border-ink/60" /> ideal cirkel
      </span>
    </div>
  )
}

function Metric({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: 'good' | 'mid' | 'bad' }) {
  const color = tone === 'good' ? COLORS.green : tone === 'mid' ? COLORS.yellow : tone === 'bad' ? COLORS.red : undefined
  return (
    <div className="rounded-2xl bg-paper/70 p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-mute">
        {color && <i className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
        {label}
      </div>
      <div className="tabular mt-1 font-display text-xl font-semibold tracking-tight">{value}</div>
      <div className="mt-0.5 text-[11px] leading-snug text-mute">{hint}</div>
    </div>
  )
}

const tone = (v: number, good: number, mid: number): 'good' | 'mid' | 'bad' => (v <= good ? 'good' : v <= mid ? 'mid' : 'bad')

function compass(deg: number) {
  // Angles are measured on screen: 0° = right (3 o'clock), increasing clockwise.
  const clock = Math.round((deg / 30 + 3) % 12 || 12)
  return `klockan ${clock}`
}

export interface Comparison {
  label: string
  attempt: Attempt
}

export default function ResultsDashboard({
  attempt,
  live,
  comparisons = [],
  isPersonalBest = false,
  warnings = [],
  actions,
  animate = true,
}: {
  attempt: Attempt
  live?: { image: RGBAImage; measurements: CircleMeasurements } | null
  comparisons?: Comparison[]
  isPersonalBest?: boolean
  warnings?: string[]
  actions?: ReactNode
  animate?: boolean
}) {
  const [exag, setExag] = useState<'1' | '5' | '10'>('5')
  const [compareIdx, setCompareIdx] = useState<number>(-1)
  const [explain, setExplain] = useState(false)
  const mt = attempt.metrics
  const breakdown = useMemo(
    () => calculateScore({ rmsDeviationPct: mt.rmsDeviationPct, ellipticityPct: mt.ellipticityPct, roughnessPct: mt.roughnessPct, completeness: mt.completeness }),
    [mt],
  )
  const profile: ProfilePoint[] = useMemo(() => attempt.profile.map((d, i) => ({ theta: (i * Math.PI * 2) / attempt.profile.length, dev: d })), [attempt.profile])
  const compareProfile =
    compareIdx >= 0 && comparisons[compareIdx] ? comparisons[compareIdx].attempt.profile.map((d, i, arr) => ({ theta: (i * Math.PI * 2) / arr.length, dev: d })) : null

  const extremes = useMemo(() => {
    let hi = { deg: 0, v: -Infinity }
    let lo = { deg: 0, v: Infinity }
    attempt.profile.forEach((v, i) => {
      if (v === null) return
      if (v > hi.v) hi = { deg: i, v }
      if (v < lo.v) lo = { deg: i, v }
    })
    return { hi, lo }
  }, [attempt.profile])

  return (
    <div className="space-y-6">
      {/* Hero */}
      <Card className="animate-fade-up overflow-hidden">
        <div className="grid items-center gap-8 p-6 sm:p-10 md:grid-cols-[auto_1fr]">
          <div className="mx-auto">
            <ScoreDial score={attempt.score} animate={animate} />
          </div>
          <div className="text-center md:text-left">
            {isPersonalBest && (
              <div className="mb-3 inline-flex animate-pop items-center gap-1.5 rounded-full bg-good/10 px-3 py-1 text-sm font-semibold text-good">
                <Icon name="trophy" size={16} /> Nytt personbästa
              </div>
            )}
            <div className="text-sm font-medium uppercase tracking-widest text-mute">{attempt.playerName}</div>
            <h2 className="mt-1 font-display text-4xl font-semibold tracking-tight sm:text-5xl" style={{ color: scoreColor(attempt.score) }}>
              {ratingLabel(attempt.rating)}
            </h2>
            <p className="mt-2 text-ink-2">{VERDICT[attempt.rating]}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2 md:justify-start">
              <span className="rounded-full bg-paper px-3 py-1.5 text-sm">
                RMS-avvikelse <b className="tabular">{mt.rmsDeviationPct.toFixed(2)}%</b>
              </span>
              {comparisons.map((c) => {
                const d = attempt.score - c.attempt.score
                return (
                  <span key={c.label} className="tabular rounded-full bg-paper px-3 py-1.5 text-sm">
                    {c.label}{' '}
                    <b style={{ color: d > 0 ? COLORS.green : d < 0 ? COLORS.red : undefined }}>
                      {d > 0 ? '+' : ''}
                      {d.toFixed(1)}
                    </b>
                  </span>
                )
              })}
            </div>
            {actions && <div className="mt-6 flex flex-wrap justify-center gap-3 md:justify-start">{actions}</div>}
          </div>
        </div>
      </Card>

      {warnings.length > 0 && (
        <div className="space-y-2">
          {warnings.map((w) => (
            <div key={w} className="flex items-start gap-2.5 rounded-2xl bg-mid/10 px-4 py-3 text-sm text-ink-2">
              <Icon name="info" size={18} className="mt-0.5 shrink-0 text-mid" />
              {w}
            </div>
          ))}
        </div>
      )}

      {/* Visuals */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="animate-fade-up p-5 sm:p-6 [animation-delay:80ms]">
          <h3 className="font-display text-lg font-semibold">Din cirkel jämfört med den ideala cirkeln</h3>
          <p className="mb-4 text-sm text-mute">Den färgade linjen är den hittade linjen, den streckade är den perfekta cirkel som passar bäst.</p>
          {live ? (
            <DetectionView image={live.image} m={live.measurements} />
          ) : attempt.thumbnail ? (
            <img src={attempt.thumbnail} alt="Analyserad cirkel" className="mx-auto w-full max-w-sm rounded-2xl" />
          ) : (
            <p className="py-10 text-center text-sm text-mute">Bilden för det här äldre försöket finns inte längre sparad.</p>
          )}
          <div className="mt-4">
            <Legend />
          </div>
        </Card>
        <Card className="animate-fade-up p-5 sm:p-6 [animation-delay:140ms]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold">Avvikelsekarta</h3>
              <p className="text-sm text-mute">Avvikelserna är förstorade så att du ser var det blev fel.</p>
            </div>
            <Segmented
              value={exag}
              onChange={setExag}
              options={[
                { value: '1', label: '1×' },
                { value: '5', label: '5×' },
                { value: '10', label: '10×' },
              ]}
            />
          </div>
          <div className="mx-auto max-w-sm">
            <DeviationPlot profile={profile} exaggerate={Number(exag)} compare={compareProfile} />
          </div>
          {comparisons.length > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-mute">Jämför med:</span>
              <Segmented
                value={String(compareIdx)}
                onChange={(v) => setCompareIdx(Number(v))}
                options={[{ value: '-1', label: 'Ingen' }, ...comparisons.map((c, i) => ({ value: String(i), label: c.label.replace('mot ', '') }))]}
              />
            </div>
          )}
        </Card>
      </div>

      <Card className="animate-fade-up p-5 sm:p-6 [animation-delay:200ms]">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-semibold">Radien runt cirkeln</h3>
            <p className="text-sm text-mute">Radiens avvikelse från medelvärdet vid varje vinkel (0° = höger sida, medurs).</p>
          </div>
          <div className="text-sm text-ink-2">
            {extremes.hi.v > -Infinity && (
              <>
                Buktar ut mest nära <b>{compass(extremes.hi.deg)}</b> (+{extremes.hi.v.toFixed(1)}%), plattast nära <b>{compass(extremes.lo.deg)}</b> ({extremes.lo.v.toFixed(1)}%)
              </>
            )}
          </div>
        </div>
        <div className="mt-4">
          <RadialChart profile={profile} />
        </div>
      </Card>

      {/* Metrics */}
      <Card className="animate-fade-up p-5 sm:p-6 [animation-delay:260ms]">
        <h3 className="mb-4 font-display text-lg font-semibold">Mätvärden</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Metric label="Medelradie" value={`${mt.meanRadiusPx.toFixed(1)} px`} hint="Medel av 720 radier i den normaliserade bilden" />
          <Metric label="Medel radiell avvikelse" value={`${mt.meanAbsDeviationPct.toFixed(2)}%`} hint="Medel |r − R| / R" tone={tone(mt.meanAbsDeviationPct, 1, 3)} />
          <Metric label="RMS-avvikelse" value={`${mt.rmsDeviationPct.toFixed(2)}%`} hint="Huvudmått: √medel((r − R)²) / R" tone={tone(mt.rmsDeviationPct, 1, 3)} />
          <Metric label="Största avvikelse" value={`${mt.maxDeviationPct.toFixed(2)}%`} hint="Största enskilda |r − R| / R" tone={tone(mt.maxDeviationPct, 2.5, 7)} />
          <Metric label="Radiens standardavvikelse" value={`${mt.stdDeviationPct.toFixed(2)}%`} hint="Stickprovets standardavvikelse / R" tone={tone(mt.stdDeviationPct, 1, 3)} />
          <Metric label="Cirkularitet" value={mt.circularity.toFixed(4)} hint="4π·Area / Omkrets² (1 = cirkel)" tone={tone(1 - mt.circularity, 0.002, 0.01)} />
          <Metric label="Ellipticitet" value={`${mt.ellipticityPct.toFixed(2)}%`} hint="(stor − lill) / storaxel" tone={tone(mt.ellipticityPct, 2, 6)} />
          <Metric label="Centrumstabilitet" value={`${mt.centerStabilityPct.toFixed(2)}%`} hint="Spridning av centrum anpassade till halvbågar" tone={tone(mt.centerStabilityPct, 1, 3)} />
          <Metric
            label="Konturens fullständighet"
            value={`${(mt.completeness * 100).toFixed(1)}%`}
            hint={mt.largestGapDeg > 0 ? `Största lucka ${mt.largestGapDeg.toFixed(1)}°` : 'Sluten kontur'}
            tone={mt.completeness >= 0.98 ? 'good' : mt.completeness >= 0.9 ? 'mid' : 'bad'}
          />
          <Metric label="Linjens ojämnhet" value={`${mt.roughnessPct.toFixed(2)}%`} hint="Fin taggighet över 8:e övertonen" tone={tone(mt.roughnessPct, 0.4, 1)} />
          <Metric label="Gupp" value={`${mt.wobblePct.toFixed(2)}%`} hint="Långsamma buktningar (övertoner 3–8)" tone={tone(mt.wobblePct, 1, 3)} />
          <Metric label="Skarpa hörn" value={String(mt.corners)} hint="Ställen som svänger tvärt" tone={mt.corners === 0 ? 'good' : mt.corners <= 2 ? 'mid' : 'bad'} />
        </div>
        <p className="mt-4 text-xs text-mute">
          {mt.perspectiveCorrected ? 'Mätt efter perspektivkorrigering (arket rätades upp före mätningen).' : 'Ingen perspektivkorrigering gjordes.'} Alla mått
          är relativa till cirkelns egen storlek, så poängen beror inte på hur stort du ritar eller på bildens upplösning.
        </p>
      </Card>

      {/* Score breakdown */}
      <Card className="animate-fade-up p-5 sm:p-6 [animation-delay:320ms]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-semibold">Var poängen försvann</h3>
          <button className="text-sm font-medium text-ink-2 underline-offset-4 hover:underline" onClick={() => setExplain((e) => !e)}>
            {explain ? 'Dölj' : 'Hur räknas poängen ut?'}
          </button>
        </div>
        <div className="mt-4 space-y-3">
          {breakdown.penalties.map((p) => (
            <div key={p.label} className="grid grid-cols-[9rem_1fr_3.5rem] items-center gap-3 text-sm sm:grid-cols-[11rem_1fr_4rem]">
              <span className="text-ink-2">{p.label}</span>
              <div className="h-2 overflow-hidden rounded-full bg-paper">
                <div className="h-full rounded-full bg-bad/80 transition-all duration-700" style={{ width: `${Math.min(100, p.points)}%` }} />
              </div>
              <span className="tabular text-right font-medium">−{p.points.toFixed(1)}</span>
            </div>
          ))}
        </div>
        {explain && (
          <div className="mt-6 space-y-3 rounded-2xl bg-paper/70 p-5 text-sm leading-relaxed text-ink-2">
            <p>
              <b>1. Mät.</b> Centrum hittas med en cirkelanpassning enligt minsta kvadratmetoden. Därifrån mäts radien till mitten av din linje vid 720 vinklar (var 0,5:e grad,
              interpolerat mellan konturpunkter). R är medelvärdet av dessa radier.
            </p>
            <p>
              <b>2. Kombinera felen.</b> Effektiv avvikelse D = √(RMS² + (k<sub>E</sub>·Ellipticitet)² + Ojämnhet²), där k<sub>E</sub> = 1/(2√2). Oberoende fel adderas i
              kvadrat. Ovalitet och taggiga linjer ingår redan i RMS, och de extra termerna räknar dem dubbelt eftersom ögat lägger märke till dem mest. Ditt D ={' '}
              <b className="tabular">{breakdown.effectiveDeviationPct.toFixed(2)}%</b>.
            </p>
            <p>
              <b>3. Formpoäng.</b> S = 100 / (1 + (D / {SCORE_PARAMS.D50}%)²). En perfekt cirkel (D = 0) får exakt 100. Kurvan är platt nära perfektion, så litet mätbrus
              kostar inga poäng, och {SCORE_PARAMS.D50} % avvikelse halverar poängen. Din: <b className="tabular">{breakdown.shapeScore.toFixed(1)}</b>.
            </p>
            <p>
              <b>4. Fullständighet.</b> Kontur som saknas kan inte mätas, och kan därför inte belönas: F = exp(−max(0, saknas − 2%) / 15%). Din:{' '}
              <b className="tabular">{breakdown.completenessFactor.toFixed(3)}</b>.
            </p>
            <p>
              <b>Slutpoäng</b> = S × F = <b className="tabular">{breakdown.score.toFixed(1)}</b>.
            </p>
          </div>
        )}
      </Card>
    </div>
  )
}
