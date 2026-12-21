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

/** One circle drawn in a tournament, in the order they were drawn. */
export interface TournamentDraw {
  stage: 'group' | 'semi1' | 'semi2' | 'final'
  /** Index into MultiplayerGame.players. */
  player: number
  attemptId: string
}

/**
 * Tournament (any player count, chosen in the setup): group stage (2 rounds,
 * random order) → top 4 to semifinals (1 vs 4, 2 vs 3, one circle each; skipped
 * with 2–3 players) → final duel between the top 2 or the semifinal winners. All random
 * choices are drawn when the tournament is created; everything else (whose
 * turn it is, standings, winners) is derived from `draws`.
 */
export interface Tournament {
  /** Random drawing order for the group stage (a permutation of player indices). */
  groupOrder: number[]
  /** Per semifinal: 0 = the higher seed draws first, 1 = the lower seed draws first. */
  semiStarters: [0 | 1, 0 | 1]
  /** 0 = the winner of semifinal 1 (group #1 without semis) starts the final, 1 = the other finalist starts. */
  finalStarter: 0 | 1
  draws: TournamentDraw[]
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
  /** 'tournament' games use `tournament` instead of `rounds`/`attempts`/`turn`. Missing = classic. */
  format?: 'classic' | 'tournament'
  tournament?: Tournament
  /**
   * Classic games with 3+ players end with a final between the top 2.
   * 0 = the #1 after the rounds starts the final, 1 = the #2 starts (random).
   * Missing = no final (2 players, or games from before finals existed).
   */
  finalStarter?: 0 | 1
  /** Circles drawn in that final, in order. */
  finalDraws?: { player: number; attemptId: string }[]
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
