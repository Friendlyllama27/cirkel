import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import ScoringPreview from '../components/ScoringPreview'
import { Card, Icon, LinkButton, ScoreBadge } from '../components/ui'
import { byDate } from '../lib/stats'
import { useStore } from '../lib/storage/localStore'

const STEPS = [
  { n: '1', title: 'Find the circle', body: 'The paper is located and straightened, the ink is separated from shadows and clutter, and your stroke is traced.' },
  { n: '2', title: 'Fit the ideal', body: 'A least-squares fit finds the best centre; 720 radii are measured around your stroke.' },
  { n: '3', title: 'Score the shape', body: 'Radial deviation, ovalness, jaggedness and gaps are combined into one fair, size-independent score.' },
]

export default function Home() {
  const state = useStore()
  const mine = useMemo(() => state.attempts.filter((a) => a.playerId === state.meId).sort(byDate), [state])
  const best = mine.reduce((b, a) => Math.max(b, a.score), 0)
  const recent = [...state.attempts].sort((a, b) => byDate(b, a)).slice(0, 5)

  return (
    <div className="space-y-16 sm:space-y-24">
      {/* Hero */}
      <section className="relative pt-4 text-center sm:pt-10">
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 sm:h-[680px] sm:w-[680px]">
          <svg viewBox="0 0 100 100" className="h-full w-full animate-[spin_60s_linear_infinite] text-line">
            <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeWidth="0.25" />
            <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" strokeWidth="0.25" strokeDasharray="1 2" />
          </svg>
        </div>
        <div className="animate-fade-up">
          <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1 text-xs font-medium text-ink-2 shadow-card">
            <span className="h-1.5 w-1.5 rounded-full bg-good" /> Real computer vision · runs on your device
          </div>
          <h1 className="mx-auto max-w-3xl font-display text-5xl font-semibold tracking-tight text-balance sm:text-7xl">How perfect is your circle?</h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-ink-2 text-balance sm:text-xl">Draw it. Upload it. Discover how close to perfect you are.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <LinkButton to="/solo" size="lg">
              <Icon name="camera" /> Start Drawing
            </LinkButton>
            <LinkButton to="/multiplayer" size="lg" variant="secondary">
              <Icon name="multi" /> Play With Friends
            </LinkButton>
          </div>
        </div>
      </section>

      {/* Personal summary */}
      <section className="grid gap-4 sm:grid-cols-3">
        <Card className="animate-fade-up p-6">
          <div className="text-xs font-medium uppercase tracking-wider text-mute">Personal best</div>
          <div className="tabular mt-2 font-display text-5xl font-semibold tracking-tight">{mine.length ? best.toFixed(1) : '—'}</div>
          <div className="mt-1 text-sm text-mute">{mine.length ? 'out of 100' : 'No attempts yet'}</div>
        </Card>
        <Card className="animate-fade-up p-6 [animation-delay:60ms]">
          <div className="text-xs font-medium uppercase tracking-wider text-mute">Attempts</div>
          <div className="tabular mt-2 font-display text-5xl font-semibold tracking-tight">{mine.length}</div>
          <div className="mt-1 text-sm text-mute">
            {state.attempts.length - mine.length > 0 ? `+${state.attempts.length - mine.length} by friends on this device` : 'Solo attempts'}
          </div>
        </Card>
        <Card className="animate-fade-up p-6 [animation-delay:120ms]">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium uppercase tracking-wider text-mute">Recent scores</div>
            {recent.length > 0 && (
              <Link to="/leaderboard" className="text-xs font-medium text-ink-2 hover:underline">
                Leaderboard
              </Link>
            )}
          </div>
          {recent.length ? (
            <ul className="mt-3 space-y-2">
              {recent.map((a) => (
                <li key={a.id}>
                  <Link to={`/attempt/${a.id}`} className="flex items-center justify-between gap-2 text-sm hover:underline">
                    <span className="truncate">{a.playerName}</span>
                    <ScoreBadge score={a.score} className="!min-w-12 !py-0.5 !text-xs" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-mute">Your latest scores will show up here.</p>
          )}
        </Card>
      </section>

      {/* Evaluation preview */}
      <section>
        <div className="mb-8 text-center">
          <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">Scored by geometry, not guesswork</h2>
          <p className="mx-auto mt-3 max-w-xl text-ink-2">Play with the sliders: this outline is measured live by the same algorithm that scores your photos.</p>
        </div>
        <Card className="p-6 sm:p-10">
          <ScoringPreview />
        </Card>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((s) => (
            <Card key={s.n} className="p-6">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-ink font-display font-semibold text-white">{s.n}</div>
              <h3 className="mt-4 font-display text-lg font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-ink-2">{s.body}</p>
            </Card>
          ))}
        </div>
      </section>
    </div>
  )
}
