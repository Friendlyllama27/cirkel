import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import ResultsDashboard, { type Comparison } from '../components/ResultsDashboard'
import { Button, EmptyState, LinkButton, formatDate } from '../components/ui'
import { byDate } from '../lib/stats'
import { store, useStore } from '../lib/storage/localStore'

export default function AttemptDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const state = useStore()
  const attempt = state.attempts.find((a) => a.id === id)
  const comparisons = useMemo(() => {
    if (!attempt) return []
    const mine = state.attempts.filter((a) => a.playerId === attempt.playerId).sort(byDate)
    const idx = mine.findIndex((a) => a.id === attempt.id)
    const out: Comparison[] = []
    if (idx > 0) out.push({ label: 'mot förra', attempt: mine[idx - 1] })
    const best = mine.reduce((b, a) => (a.score > b.score ? a : b), mine[0])
    if (best && best.id !== attempt.id && best.id !== mine[idx - 1]?.id) out.push({ label: 'mot bästa', attempt: best })
    return out
  }, [attempt, state.attempts])

  if (!attempt) return <EmptyState title="Försöket hittades inte" body="Det kan ha raderats." action={<LinkButton to="/stats">Tillbaka till statistiken</LinkButton>} />

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => nav(-1)}>
          ← Tillbaka
        </Button>
        <span className="text-sm text-mute">{formatDate(attempt.createdAt)}</span>
      </div>
      <ResultsDashboard
        attempt={attempt}
        comparisons={comparisons}
        animate={false}
        actions={
          <Button
            variant="danger"
            onClick={() => {
              if (confirm('Radera det här försöket?')) {
                store.deleteAttempt(attempt.id)
                nav(-1)
              }
            }}
          >
            Radera försöket
          </Button>
        }
      />
    </div>
  )
}
