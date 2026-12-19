import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import AttemptList from '../components/AttemptList'
import { Card, EmptyState, Icon, LinkButton, PageHeader, ScoreBadge, Segmented, formatDate } from '../components/ui'
import { MIN_ATTEMPTS_FOR_AVERAGE, leaderboards, type PlayerSummary } from '../lib/stats'
import { ratingLabel } from '../lib/analysis/scoreCalculator'
import { useStore } from '../lib/storage/localStore'

type Tab = 'highest' | 'average' | 'improved' | 'recent'

function Rank({ n }: { n: number }) {
  const medal = ['#d4a017', '#a8a9ad', '#b0703c'][n - 1]
  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
      style={medal ? { background: medal, color: 'white' } : { background: '#f6f5f2', color: '#3a3a3c' }}
    >
      {n}
    </span>
  )
}

function PlayerRows({ players, value }: { players: PlayerSummary[]; value: (p: PlayerSummary) => React.ReactNode }) {
  return (
    <ul className="divide-y divide-line/70">
      {players.map((p, i) => (
        <li key={p.playerId} className="flex items-center gap-4 py-3">
          <Rank n={i + 1} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{p.name}</div>
            <div className="text-xs text-mute">
              {p.attempts} försök · bäst {p.best.toFixed(1)} · spelade senast {formatDate(p.lastPlayed)}
            </div>
          </div>
          {value(p)}
        </li>
      ))}
    </ul>
  )
}

export default function Leaderboard() {
  const state = useStore()
  const boards = useMemo(() => leaderboards(state.attempts), [state.attempts])
  const [tab, setTab] = useState<Tab>('highest')

  return (
    <div>
      <PageHeader
        title="Topplista"
        subtitle={
          <>
            Alla som har spelat på den här enheten, solo och i sällskapsspel. <span className="whitespace-nowrap">Topplistor online finns inte än.</span>
          </>
        }
      />
      {state.attempts.length === 0 ? (
        <EmptyState
          title="Inga poäng än"
          body="Rita din första cirkel eller starta ett spel med vänner för att fylla topplistan."
          action={<LinkButton to="/play">Spela nu</LinkButton>}
        />
      ) : (
        <>
          <div className="mb-5 overflow-x-auto pb-1">
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'highest', label: 'Högsta poäng' },
                { value: 'average', label: 'Bästa snitt' },
                { value: 'improved', label: 'Mest förbättrad' },
                { value: 'recent', label: 'Senaste' },
              ]}
            />
          </div>
          <Card className="animate-fade-up p-5 sm:p-6" key={tab}>
            {tab === 'highest' && (
              <ul className="divide-y divide-line/70">
                {boards.highest.map((a, i) => (
                  <li key={a.id}>
                    <Link to={`/attempt/${a.id}`} className="-mx-2 flex items-center gap-4 rounded-2xl px-2 py-3 hover:bg-paper">
                      <Rank n={i + 1} />
                      {a.thumbnail && <img src={a.thumbnail} alt="" className="h-11 w-11 rounded-xl object-cover" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{a.playerName}</div>
                        <div className="text-xs text-mute">
                          {ratingLabel(a.rating)} · {formatDate(a.createdAt)}
                        </div>
                      </div>
                      <ScoreBadge score={a.score} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {tab === 'average' &&
              (boards.bestAverage.length ? (
                <PlayerRows players={boards.bestAverage} value={(p) => <ScoreBadge score={p.average} />} />
              ) : (
                <p className="py-8 text-center text-sm text-mute">Spelare behöver minst {MIN_ATTEMPTS_FOR_AVERAGE} försök för att synas här.</p>
              ))}
            {tab === 'improved' &&
              (boards.mostImproved.length ? (
                <>
                  <PlayerRows
                    players={boards.mostImproved}
                    value={(p) => (
                      <span className={`tabular font-semibold ${(p.improvement ?? 0) >= 0 ? 'text-good' : 'text-bad'}`}>
                        {(p.improvement ?? 0) >= 0 ? '+' : ''}
                        {(p.improvement ?? 0).toFixed(1)}
                      </span>
                    )}
                  />
                  <p className="mt-3 text-xs text-mute">Snittet av de tre senaste försöken minus snittet av de tre första (kräver minst 4 försök).</p>
                </>
              ) : (
                <p className="py-8 text-center text-sm text-mute">Spelare behöver minst 4 försök för att visa förbättring.</p>
              ))}
            {tab === 'recent' && <AttemptList attempts={boards.recent} showPlayer />}
          </Card>
          <p className="mt-6 flex items-center gap-2 text-xs text-mute">
            <Icon name="info" size={16} /> Poängen sparas bara i den här webbläsaren. Alla som använder enheten delar samma topplista.
          </p>
        </>
      )}
    </div>
  )
}
