import { useEffect, useState } from 'react'

/** Full-screen 3-2-1-Draw! countdown before a player's turn. */
export default function Countdown({ name, onDone }: { name: string; onDone: () => void }) {
  const steps = ['3', '2', '1', 'Draw!']
  const [i, setI] = useState(0)
  useEffect(() => {
    if (i >= steps.length) {
      onDone()
      return
    }
    const t = setTimeout(() => setI((x) => x + 1), i === steps.length - 1 ? 800 : 900)
    try {
      navigator.vibrate?.(i === steps.length - 1 ? 120 : 40)
    } catch {
      /* not supported */
    }
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i])
  const label = steps[Math.min(i, steps.length - 1)]
  const isGo = i >= steps.length - 1
  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center transition-colors duration-300 ${isGo ? 'bg-good' : 'bg-ink'}`}
      role="status"
      aria-live="assertive"
    >
      <p className="mb-6 text-sm font-medium uppercase tracking-[0.3em] text-white/60">{name}</p>
      <div key={i} className="animate-pop font-display font-bold tracking-tighter text-white" style={{ fontSize: isGo ? 'min(26vw, 180px)' : 'min(48vw, 320px)', lineHeight: 1 }}>
        {label}
      </div>
      <svg className="absolute" width="min(80vw, 520px)" viewBox="0 0 100 100" style={{ width: 'min(80vw, 520px)' }} aria-hidden="true">
        <circle
          key={i}
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke="white"
          strokeOpacity="0.18"
          strokeWidth="1.2"
          strokeDasharray="289"
          strokeDashoffset="289"
          style={{ animation: 'dash 0.9s linear forwards' }}
        />
      </svg>
      <style>{`@keyframes dash { to { stroke-dashoffset: 0; } }`}</style>
    </div>
  )
}
