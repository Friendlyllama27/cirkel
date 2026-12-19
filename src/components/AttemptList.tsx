import { Link } from 'react-router-dom'
import type { Attempt } from '../lib/storage/types'
import { ratingLabel } from '../lib/analysis/scoreCalculator'
import { ScoreBadge, formatDate } from './ui'

export default function AttemptList({ attempts, showPlayer = false, bestId }: { attempts: Attempt[]; showPlayer?: boolean; bestId?: string }) {
  return (
    <ul className="divide-y divide-line/70">
      {attempts.map((a) => (
        <li key={a.id}>
          <Link to={`/attempt/${a.id}`} className="-mx-2 flex items-center gap-4 rounded-2xl px-2 py-3 transition-colors hover:bg-paper">
            {a.thumbnail ? (
              <img src={a.thumbnail} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-paper">
                <svg width="26" height="26" viewBox="0 0 26 26" className="text-mute">
                  <circle cx="13" cy="13" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">
                {showPlayer ? a.playerName : ratingLabel(a.rating)}
                {a.id === bestId && <span className="ml-2 rounded-full bg-good/10 px-2 py-0.5 text-xs font-semibold text-good">Bäst</span>}
              </div>
              <div className="truncate text-xs text-mute">
                {showPlayer && `${ratingLabel(a.rating)} · `}
                {formatDate(a.createdAt)} · RMS {a.metrics.rmsDeviationPct.toFixed(2)}%{a.mode === 'multiplayer' ? ' · sällskapsspel' : ''}
              </div>
            </div>
            <ScoreBadge score={a.score} />
          </Link>
        </li>
      ))}
    </ul>
  )
}
