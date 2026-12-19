import { Link } from 'react-router-dom'
import { Card, Icon, PageHeader } from '../components/ui'

const TIPS = [
  'Use white or light paper and a dark pen or marker.',
  'Shoot from directly above, or keep the whole sheet in the photo so we can straighten it.',
  'Even light is best. Avoid your own shadow across the circle.',
  'One circle per sheet works best. Close the circle where you started.',
]

function ModeCard({ to, icon, title, body, cta }: { to: string; icon: string; title: string; body: string; cta: string }) {
  return (
    <Link to={to} className="group block">
      <Card className="h-full p-7 transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-lift sm:p-9">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink text-white">
          <Icon name={icon} size={28} />
        </div>
        <h2 className="mt-6 font-display text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-2 text-ink-2">{body}</p>
        <div className="mt-6 inline-flex items-center gap-2 font-medium">
          {cta} <Icon name="arrow" size={18} className="transition-transform group-hover:translate-x-1" />
        </div>
      </Card>
    </Link>
  )
}

export default function Play() {
  return (
    <div>
      <PageHeader title="Play" subtitle="Choose how you want to play." />
      <div className="grid gap-5 md:grid-cols-2">
        <ModeCard to="/solo" icon="solo" title="Solo" body="Practise on your own, track your personal best and see how you improve over time." cta="Start drawing" />
        <ModeCard
          to="/multiplayer"
          icon="multi"
          title="Local multiplayer"
          body="2–12 players on one device, no time limit. With 3–6 players the top 2 meet in a final; with 7 or more it becomes a tournament with group stage, semifinals and a final."
          cta="Play with friends"
        />
      </div>
      <Card className="mt-8 p-6 sm:p-8">
        <h3 className="font-display text-lg font-semibold">Tips for an accurate measurement</h3>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {TIPS.map((t) => (
            <li key={t} className="flex gap-3 text-sm text-ink-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-good" />
              {t}
            </li>
          ))}
        </ul>
        <p className="mt-5 text-xs text-mute">Online multiplayer is not available yet. All games are played locally on this device.</p>
      </Card>
    </div>
  )
}
