import { useMemo, useRef, useState } from 'react'
import AnalysisFlow from '../components/AnalysisFlow'
import AttemptList from '../components/AttemptList'
import ResultsDashboard, { type Comparison } from '../components/ResultsDashboard'
import { Button, Card, Icon, LinkButton, PageHeader, Stat } from '../components/ui'
import { attemptFromResult } from '../lib/attempts'
import type { AnalysisSuccess } from '../lib/pipeline'
import { byDate } from '../lib/stats'
import { store, useStore } from '../lib/storage/localStore'
import type { Attempt } from '../lib/storage/types'

interface Current {
  attempt: Attempt
  result: AnalysisSuccess
  comparisons: Comparison[]
  isBest: boolean
  retry: () => void
}

export default function SoloGame() {
  const state = useStore()
  const me = state.players.find((p) => p.id === state.meId)!
  const mine = useMemo(() => state.attempts.filter((a) => a.playerId === me.id).sort(byDate), [state.attempts, me.id])
  const best = useMemo(() => mine.reduce<Attempt | null>((b, a) => (!b || a.score > b.score ? a : b), null), [mine])
  const [current, setCurrent] = useState<Current | null>(null)
  const [adjusting, setAdjusting] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const replaceId = useRef<string | null>(null)

  const onResult = (r: AnalysisSuccess, retry: () => void) => {
    // An adjusted re-measurement replaces the attempt it corrects.
    if (replaceId.current) store.deleteAttempt(replaceId.current)
    replaceId.current = null
    const previous = store
      .getState()
      .attempts.filter((a) => a.playerId === me.id)
      .sort(byDate)
    const prevBest = previous.reduce<Attempt | null>((b, a) => (!b || a.score > b.score ? a : b), null)
    const last = previous[previous.length - 1]
    const attempt = attemptFromResult(r, me, { mode: 'solo' })
    store.addAttempt(attempt)
    const comparisons: Comparison[] = []
    if (last) comparisons.push({ label: 'vs last', attempt: last })
    if (prevBest) comparisons.push({ label: 'vs best', attempt: prevBest })
    setCurrent({ attempt, result: r, comparisons: dedupe(comparisons), isBest: !!prevBest && attempt.score > prevBest.score, retry })
    setAdjusting(false)
  }

  const avg = mine.length ? mine.reduce((s, a) => s + a.score, 0) / mine.length : 0

  return (
    <div>
      <PageHeader
        title="Solo"
        subtitle="Practise on your own, beat your personal best and watch yourself improve."
        actions={
          <LinkButton to="/stats" variant="secondary">
            Your statistics
          </LinkButton>
        }
      />

      <Card className="mb-6 grid grid-cols-2 gap-6 p-5 sm:grid-cols-4 sm:p-6">
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-mute">Player</div>
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const v = new FormData(e.currentTarget).get('name') as string
                store.renamePlayer(me.id, v)
                setEditingName(false)
              }}
            >
              <input
                name="name"
                autoFocus
                defaultValue={me.name}
                maxLength={24}
                onBlur={(e) => (store.renamePlayer(me.id, e.target.value), setEditingName(false))}
                className="mt-1 w-full rounded-lg border border-line bg-paper px-2 py-1 font-display text-xl font-semibold outline-none focus:border-ink"
              />
            </form>
          ) : (
            <button className="mt-1 text-left font-display text-2xl font-semibold tracking-tight hover:underline" onClick={() => setEditingName(true)} title="Change name">
              {me.name}
            </button>
          )}
        </div>
        <Stat label="Personal best" value={best ? best.score.toFixed(1) : '—'} />
        <Stat label="Attempts" value={mine.length} />
        <Stat label="Average" value={mine.length ? avg.toFixed(1) : '—'} />
      </Card>

      {current && !adjusting ? (
        <ResultsDashboard
          key={current.attempt.id}
          attempt={current.attempt}
          live={{ image: current.result.detection.image, measurements: current.result.measurements }}
          comparisons={current.comparisons}
          isPersonalBest={current.isBest}
          warnings={current.result.detection.warnings}
          actions={
            <>
              <Button size="lg" onClick={() => setCurrent(null)}>
                <Icon name="refresh" /> Try again
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  replaceId.current = current.attempt.id
                  setAdjusting(true)
                  current.retry()
                }}
              >
                <Icon name="adjust" /> Adjust detection
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  store.deleteAttempt(current.attempt.id)
                  setCurrent(null)
                }}
              >
                Discard
              </Button>
            </>
          }
        />
      ) : null}
      {/* The flow stays mounted while adjusting so it can show the adjustment tool. */}
      <div className={current && !adjusting ? 'hidden' : ''}>
        <AnalysisFlow
          onResult={onResult}
          onCancel={() => {
            replaceId.current = null
            setAdjusting(false)
          }}
          title={mine.length ? 'Draw another circle' : 'Draw your first circle'}
        />
      </div>

      {mine.length > 0 && (
        <Card className="mt-8 p-5 sm:p-6">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold">Previous attempts</h3>
            <LinkButton to="/stats" variant="ghost" size="sm">
              All statistics <Icon name="arrow" size={16} />
            </LinkButton>
          </div>
          <AttemptList attempts={[...mine].reverse().slice(0, 8)} bestId={best?.id} />
        </Card>
      )}
    </div>
  )
}

function dedupe(c: Comparison[]) {
  const seen = new Set<string>()
  return c.filter((x) => (seen.has(x.attempt.id) ? false : (seen.add(x.attempt.id), true)))
}
