import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { Icon } from './components/ui'
import Home from './pages/Home'
import Play from './pages/Play'
import SoloGame from './pages/SoloGame'
import MultiplayerGame from './pages/MultiplayerGame'
import Leaderboard from './pages/Leaderboard'
import StatisticsDashboard from './pages/StatisticsDashboard'
import AttemptDetail from './pages/AttemptDetail'

const NAV = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/play', label: 'Play', icon: 'play' },
  { to: '/solo', label: 'Solo', icon: 'solo' },
  { to: '/multiplayer', label: 'Multiplayer', icon: 'multi' },
  { to: '/leaderboard', label: 'Leaderboard', icon: 'trophy' },
  { to: '/stats', label: 'Statistics', icon: 'chart' },
]

function Logo() {
  return (
    <NavLink to="/" className="flex items-center gap-2.5">
      <svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="18" fill="#1c1c1e" />
        <circle cx="32" cy="32" r="17" fill="none" stroke="#1f9d63" strokeWidth="5" />
      </svg>
      <span className="font-display text-[17px] font-semibold tracking-tight">Circle Challenge</span>
    </NavLink>
  )
}

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])
  return (
    <div className="min-h-screen pb-24 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-line/60 bg-paper/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) => `rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-ink text-white' : 'text-ink-2 hover:bg-ink/5'}`}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 sm:py-12">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/play" element={<Play />} />
          <Route path="/solo" element={<SoloGame />} />
          <Route path="/multiplayer" element={<MultiplayerGame />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/stats" element={<StatisticsDashboard />} />
          <Route path="/attempt/:id" element={<AttemptDetail />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <footer className="mx-auto hidden max-w-6xl px-5 pb-10 text-xs text-mute md:block">
        All image processing happens on your device. Scores are stored locally in this browser.
      </footer>

      {/* Mobile tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-paper/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden" aria-label="Main">
        <div className="grid grid-cols-6">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium ${isActive ? 'text-ink' : 'text-mute'}`}
            >
              <Icon name={n.icon} size={22} />
              <span className="max-w-full truncate px-0.5">
                {n.label === 'Multiplayer' ? 'Friends' : n.label === 'Leaderboard' ? 'Ranks' : n.label === 'Statistics' ? 'Stats' : n.label}
              </span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
