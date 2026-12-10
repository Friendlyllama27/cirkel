/**
 * On-device DataStore backed by localStorage.
 */
import { useSyncExternalStore } from 'react'
import type { Attempt, DataStore, MultiplayerGame, Player, StoreState } from './types'

const KEY = 'circle-challenge:v1'
/** Keep thumbnails only for the most recent attempts so storage stays small. */
const MAX_THUMBNAILS = 80

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

function initialState(): StoreState {
  const me: Player = { id: uid(), name: 'You', createdAt: new Date().toISOString() }
  return { version: 1, meId: me.id, players: [me], attempts: [], games: [] }
}

export function createLocalStore(storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null): DataStore {
  let state: StoreState
  try {
    const raw = storage?.getItem(KEY)
    state = raw ? (JSON.parse(raw) as StoreState) : initialState()
    if (state.version !== 1 || !state.players.some((p) => p.id === state.meId)) state = initialState()
  } catch {
    state = initialState()
  }
  const listeners = new Set<() => void>()

  const persist = () => {
    if (!storage) return
    const write = (s: StoreState) => storage.setItem(KEY, JSON.stringify(s))
    try {
      write(state)
    } catch {
      // Quota exceeded: drop thumbnails progressively, oldest first.
      const sorted = [...state.attempts].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      for (let keep = MAX_THUMBNAILS / 2; keep >= 0; keep = Math.floor(keep / 2)) {
        const allowed = new Set(sorted.slice(-keep).map((a) => a.id))
        state = { ...state, attempts: state.attempts.map((a) => (allowed.has(a.id) ? a : { ...a, thumbnail: undefined })) }
        try {
          write(state)
          return
        } catch {
          if (keep === 0) return
        }
      }
    }
  }

  const set = (next: StoreState) => {
    state = next
    persist()
    listeners.forEach((l) => l())
  }

  return {
    getState: () => state,
    subscribe(l) {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    addAttempt(a: Attempt) {
      let attempts = [...state.attempts, a]
      const withThumb = attempts.filter((x) => x.thumbnail).sort((x, y) => y.createdAt.localeCompare(x.createdAt))
      if (withThumb.length > MAX_THUMBNAILS) {
        const drop = new Set(withThumb.slice(MAX_THUMBNAILS).map((x) => x.id))
        attempts = attempts.map((x) => (drop.has(x.id) ? { ...x, thumbnail: undefined } : x))
      }
      set({ ...state, attempts })
    },
    deleteAttempt(id: string) {
      set({ ...state, attempts: state.attempts.filter((a) => a.id !== id) })
    },
    ensurePlayer(name: string): Player {
      const clean = name.trim().slice(0, 24) || 'Player'
      const existing = state.players.find((p) => p.name.toLowerCase() === clean.toLowerCase())
      if (existing) return existing
      const p: Player = { id: uid(), name: clean, createdAt: new Date().toISOString() }
      set({ ...state, players: [...state.players, p] })
      return p
    },
    renamePlayer(id: string, name: string) {
      const clean = name.trim().slice(0, 24)
      if (!clean) return
      set({
        ...state,
        players: state.players.map((p) => (p.id === id ? { ...p, name: clean } : p)),
        attempts: state.attempts.map((a) => (a.playerId === id ? { ...a, playerName: clean } : a)),
      })
    },
    saveGame(g: MultiplayerGame) {
      const exists = state.games.some((x) => x.id === g.id)
      set({ ...state, games: exists ? state.games.map((x) => (x.id === g.id ? g : x)) : [...state.games, g] })
    },
    deleteGame(id: string) {
      set({ ...state, games: state.games.filter((g) => g.id !== id) })
    },
    clearAll() {
      set(initialState())
    },
  }
}

export const store: DataStore = createLocalStore()

/** Subscribe a component to the store. Returns the (immutable) state; derive with useMemo. */
export function useStore(): StoreState {
  return useSyncExternalStore(store.subscribe, store.getState)
}
