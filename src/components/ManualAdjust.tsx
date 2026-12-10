import { useEffect, useMemo, useRef, useState } from 'react'
import type { Circle } from '../lib/analysis/geometry'
import { imageToCanvas } from '../lib/render'
import type { RGBAImage } from '../lib/vision/imageOps'
import { Button, Icon } from './ui'

/**
 * Manual adjustment: the user drags a guide circle over their drawing
 * (move by dragging inside, resize with the handle). Detection then searches
 * for the drawn stroke only near the guide — the score is still measured
 * from the ink, never from the guide itself.
 */
export default function ManualAdjust({
  image,
  initial,
  message,
  perspective,
  onPerspective,
  onSubmit,
  onCancel,
}: {
  image: RGBAImage
  initial: Circle | null
  message?: string
  perspective: boolean
  onPerspective?: (v: boolean) => void
  onSubmit: (c: Circle) => void
  onCancel: () => void
}) {
  const bg = useMemo(() => imageToCanvas(image).toDataURL('image/jpeg', 0.9), [image])
  const [circle, setCircle] = useState<Circle>(() => initial ?? { cx: image.width / 2, cy: image.height / 2, r: Math.min(image.width, image.height) * 0.3 })
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<{ mode: 'move' | 'resize'; dx: number; dy: number } | null>(null)

  useEffect(() => {
    if (initial) setCircle(initial)
  }, [initial])

  const toImage = (e: React.PointerEvent) => {
    const rect = svg.current!.getBoundingClientRect()
    return { x: ((e.clientX - rect.left) / rect.width) * image.width, y: ((e.clientY - rect.top) / rect.height) * image.height }
  }

  const onDown = (mode: 'move' | 'resize') => (e: React.PointerEvent) => {
    e.stopPropagation()
    ;(e.target as Element).setPointerCapture(e.pointerId)
    const p = toImage(e)
    drag.current = { mode, dx: p.x - circle.cx, dy: p.y - circle.cy }
  }
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return
    const p = toImage(e)
    if (drag.current.mode === 'move') setCircle((c) => ({ ...c, cx: p.x - drag.current!.dx, cy: p.y - drag.current!.dy }))
    else setCircle((c) => ({ ...c, r: Math.max(15, Math.hypot(p.x - c.cx, p.y - c.cy)) }))
  }
  const onUp = () => (drag.current = null)
  // Tap elsewhere to move the guide there.
  const onBgDown = (e: React.PointerEvent) => {
    const p = toImage(e)
    setCircle((c) => ({ ...c, cx: p.x, cy: p.y }))
  }

  const handleR = Math.max(10, Math.min(image.width, image.height) / 40)
  const hx = circle.cx + circle.r * Math.cos(-Math.PI / 4)
  const hy = circle.cy + circle.r * Math.sin(-Math.PI / 4)

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex items-start gap-3 rounded-2xl bg-mid/10 p-4 text-sm text-ink-2">
        <Icon name="info" className="mt-0.5 shrink-0 text-mid" />
        <div>
          {message && <p className="font-medium text-ink">{message}</p>}
          <p className={message ? 'mt-1' : ''}>
            Drag the guide so it sits on top of your drawn circle, and resize it with the round handle. We will then measure the ink near the guide.
          </p>
        </div>
      </div>
      <div className="relative mx-auto w-full overflow-hidden rounded-3xl bg-ink/5 shadow-card" style={{ maxWidth: Math.max(320, (image.width / image.height) * 620) }}>
        <img src={bg} alt="Your photo" className="block w-full select-none" draggable={false} />
        <svg
          ref={svg}
          viewBox={`0 0 ${image.width} ${image.height}`}
          className="absolute inset-0 h-full w-full touch-none"
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerDown={onBgDown}
        >
          <defs>
            <mask id="hole">
              <rect width={image.width} height={image.height} fill="white" />
              <circle cx={circle.cx} cy={circle.cy} r={circle.r * 1.35} fill="black" />
            </mask>
          </defs>
          <rect width={image.width} height={image.height} fill="rgba(0,0,0,0.35)" mask="url(#hole)" />
          <circle
            cx={circle.cx}
            cy={circle.cy}
            r={circle.r * 1.35}
            fill="none"
            stroke="white"
            strokeOpacity={0.5}
            strokeWidth={handleR / 5}
            strokeDasharray={`${handleR / 2} ${handleR / 2}`}
          />
          <circle
            cx={circle.cx}
            cy={circle.cy}
            r={circle.r * 0.65}
            fill="none"
            stroke="white"
            strokeOpacity={0.5}
            strokeWidth={handleR / 5}
            strokeDasharray={`${handleR / 2} ${handleR / 2}`}
          />
          <circle
            cx={circle.cx}
            cy={circle.cy}
            r={circle.r}
            fill="rgba(31,157,99,0.06)"
            stroke="#1f9d63"
            strokeOpacity={0.55}
            strokeWidth={handleR / 7}
            strokeDasharray={`${handleR} ${handleR / 2}`}
            className="cursor-move"
            onPointerDown={onDown('move')}
          />
          <circle cx={hx} cy={hy} r={handleR} fill="white" stroke="#1c1c1e" strokeWidth={handleR / 4} className="cursor-nwse-resize" onPointerDown={onDown('resize')} />
          <path
            d={`M${circle.cx - handleR} ${circle.cy}H${circle.cx + handleR}M${circle.cx} ${circle.cy - handleR}V${circle.cy + handleR}`}
            stroke="white"
            strokeWidth={handleR / 5}
          />
        </svg>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <Button variant="ghost" onClick={onCancel}>
          Use another photo
        </Button>
        {onPerspective && (
          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-line bg-card px-4 py-2 text-sm shadow-card">
            <input type="checkbox" checked={perspective} onChange={(e) => onPerspective(e.target.checked)} className="accent-ink" />
            Perspective correction
          </label>
        )}
        <Button size="lg" onClick={() => onSubmit(circle)}>
          Measure this circle <Icon name="arrow" />
        </Button>
      </div>
    </div>
  )
}
