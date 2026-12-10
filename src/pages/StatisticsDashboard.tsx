import { useMemo, useState } from 'react'
import AttemptList from '../components/AttemptList'
import { ScoreHistory } from '../components/charts'
import { Button, Card, EmptyState, LinkButton, PageHeader, Stat } from '../components/ui'
import { COLORS } from '../lib/render'
import { personalStats } from '../lib/stats'
import { store, useStore } from '../lib/storage/localStore'

const RATING_COLORS: Record<string, string> = { Excellent: COLORS.green, Great: '#58b98a', Good: COLORS.yellow, Average: '#ef8a4a', Poor: COLORS.red }

export default function StatisticsDashboard() {
  const state = useStore()
  const playersWithAttempts = useMemo(() => state.players.filter((p) => p.id === state.meId || state.attempts.some((a) => a.playerId === p.id)), [state])
  const [playerId, setPlayerId] = useState(state.meId)
  const player = state.players.find((p) => p.id === playerId) ?? state.players.find((p) => p.id === state.meId)!
  const s = useMemo(() => personalStats(state.attempts, player.id), [state.attempts, player.id])
  const [showAll, setShowAll] = useState(false)

  return (
    <div>
      <PageHeader
        title="Statistics"
        subtitle="Your progress, strengths and the things to work on."
        actions={
          playersWithAttempts.length > 1 ? (
            <select
              value={player.id}
              onChange={(e) => setPlayerId(e.target.value)}
              className="h-11 rounded-full border border-line bg-card px-4 text-sm font-medium shadow-card outline-none"
              aria-label="Player"
            >
              {playersWithAttempts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.id === state.meId ? ' (you)' : ''}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />
      {s.count === 0 ? (
        <EmptyState
          title={`No attempts for ${player.name} yet`}
          body="Analyse a circle to start tracking your progress."
          action={<LinkButton to="/solo">Start drawing</LinkButton>}
        />
      ) : (
        <div className="space-y-6">
          <Card className="grid animate-fade-up grid-cols-2 gap-6 p-5 sm:grid-cols-4 sm:p-6">
            <Stat label="Personal best" value={s.best!.score.toFixed(1)} hint={s.best!.rating} />
            <Stat label="Attempts" value={s.count} />
            <Stat label="Average" value={s.average.toFixed(1)} hint={`Last 10: ${s.last10Average.toFixed(1)}`} />
            <Stat
              label="Trend"
              value={
                <span className={s.trendPerAttempt > 0.05 ? 'text-good' : s.trendPerAttempt < -0.05 ? 'text-bad' : ''}>
                  {s.count < 2 ? '—' : `${s.trendPerAttempt >= 0 ? '+' : ''}${s.trendPerAttempt.toFixed(2)}`}
                </span>
              }
              hint="points per attempt"
            />
          </Card>

          <Card className="animate-fade-up p-5 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg font-semibold">Improvement over time</h3>
              <div className="flex items-center gap-4 text-xs text-mute">
                <span className="flex items-center gap-1.5">
                  <i className="h-0.5 w-4 bg-ink" /> score
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: COLORS.green }} /> personal best
                </span>
              </div>
            </div>
            <ScoreHistory scores={s.attempts.map((a) => a.score)} />
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5 sm:p-6">
              <h3 className="mb-4 font-display text-lg font-semibold">Average measurements</h3>
              <div className="grid grid-cols-2 gap-4">
                <Stat label="RMS deviation" value={`${s.averages.rms.toFixed(2)}%`} />
                <Stat label="Ellipticity" value={`${s.averages.ellipticity.toFixed(2)}%`} />
                <Stat label="Roughness" value={`${s.averages.roughness.toFixed(2)}%`} />
                <Stat label="Completeness" value={`${(s.averages.completeness * 100).toFixed(1)}%`} />
                <Stat label="Circularity" value={s.averages.circularity.toFixed(4)} />
              </div>
              {s.weakness && (
                <div className="mt-6 rounded-2xl bg-paper p-4 text-sm">
                  <div className="text-xs font-medium uppercase tracking-wider text-mute">Biggest point-loser</div>
                  <div className="mt-1 text-ink">{s.weakness}</div>
                </div>
              )}
            </Card>
            <Card className="p-5 sm:p-6">
              <h3 className="mb-4 font-display text-lg font-semibold">Ratings</h3>
              <div className="space-y-3">
                {Object.entries(s.ratingCounts).map(([r, n]) => (
                  <div key={r} className="grid grid-cols-[5.5rem_1fr_2rem] items-center gap-3 text-sm">
                    <span className="text-ink-2">{r}</span>
                    <div className="h-2.5 overflow-hidden rounded-full bg-paper">
                      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(n / s.count) * 100}%`, background: RATING_COLORS[r] }} />
                    </div>
                    <span className="tabular text-right font-medium">{n}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card className="p-5 sm:p-6">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">All attempts</h3>
              {player.id === state.meId && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    if (confirm('Delete ALL scores, players and games stored on this device?')) store.clearAll()
                  }}
                >
                  Reset all data
                </Button>
              )}
            </div>
            <AttemptList attempts={[...s.attempts].reverse().slice(0, showAll ? undefined : 10)} bestId={s.best?.id} />
            {s.count > 10 && (
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowAll((x) => !x)}>
                {showAll ? 'Show less' : `Show all ${s.count}`}
              </Button>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
