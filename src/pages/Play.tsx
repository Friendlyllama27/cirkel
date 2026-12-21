import { Link } from 'react-router-dom'
import { Card, Icon, PageHeader } from '../components/ui'

const TIPS = [
  'Använd vitt eller ljust papper och en mörk penna eller tusch.',
  'Fota rakt ovanifrån, eller få med hela arket så att vi kan räta upp det.',
  'Jämnt ljus är bäst. Undvik att din egen skugga hamnar över cirkeln.',
  'En cirkel per ark fungerar bäst. Stäng cirkeln där du började.',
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
      <PageHeader title="Spela" subtitle="Välj hur du vill spela." />
      <div className="grid gap-5 md:grid-cols-2">
        <ModeCard to="/solo" icon="solo" title="Solo" body="Öva på egen hand, följ ditt personbästa och se hur du förbättras över tid." cta="Börja rita" />
        <ModeCard
          to="/multiplayer"
          icon="multi"
          title="Lokalt flerspelarläge"
          body="2–12 spelare på en enhet, utan tidsgräns. Välj vanlig tävling (med 3 eller fler spelare möts de två bästa i en final) eller turnering med gruppspel, semifinaler och final."
          cta="Spela med vänner"
        />
      </div>
      <Card className="mt-8 p-6 sm:p-8">
        <h3 className="font-display text-lg font-semibold">Tips för en exakt mätning</h3>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {TIPS.map((t) => (
            <li key={t} className="flex gap-3 text-sm text-ink-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-good" />
              {t}
            </li>
          ))}
        </ul>
        <p className="mt-5 text-xs text-mute">Flerspelarläge online finns inte än. Alla spel spelas lokalt på den här enheten.</p>
      </Card>
    </div>
  )
}
