/**
 * Persistent data model. All game data goes through the `DataStore`
 * interface so the local (on-device) implementation can later be swapped for,
 * or synchronised with, an online backend such as Supabase without touching
 * the UI. Online multiplayer and global leaderboards are NOT implemented.
 */

export interface Player {
  id: string
  name: string
  createdAt: string
}

export interface AttemptMetrics {
  meanRadiusPx: number
  meanAbsDeviationPct: number
  rmsDeviationPct: number
  maxDeviationPct: number
  stdDeviationPct: number
  circularity: number
  ellipticityPct: number
  centerStabilityPct: number
  completeness: number
  largestGapDeg: number
  wobblePct: number
  roughnessPct: number
  corners: number
  effectiveDeviationPct: number
  perspectiveCorrected: boolean
}

export interface Attempt {
  id: string
  createdAt: string
  playerId: string
  playerName: string
  mode: 'solo' | 'multiplayer'
  gameId?: string
  round?: number
  score: number
  rating: string
  metrics: AttemptMetrics
  /** Signed radial deviation (% of R) for each degree 0..359, null = gap. Used for comparisons. */
  profile: (number | null)[]
  /** Small JPEG data URL of the analysed circle with overlay (may be dropped for old attempts to save space). */
  thumbnail?: string
}

export interface GamePlayer {
  playerId: string
  name: string
}

export interface MultiplayerGame {
  id: string
  createdAt: string
  players: GamePlayer[]
  rounds: number
  /** attemptIds[playerIndex][round] */
  attempts: (string | null)[][]
  status: 'playing' | 'finished'
  /** Whose turn: player index and round. */
  turn: { player: number; round: number }
  rematchOf?: string
}

export interface StoreState {
  version: 1
  meId: string
  players: Player[]
  attempts: Attempt[]
  games: MultiplayerGame[]
}

export interface DataStore {
  getState(): StoreState
  subscribe(listener: () => void): () => void
  addAttempt(a: Attempt): void
  deleteAttempt(id: string): void
  ensurePlayer(name: string): Player
  renamePlayer(id: string, name: string): void
  saveGame(g: MultiplayerGame): void
  deleteGame(id: string): void
  clearAll(): void
}
