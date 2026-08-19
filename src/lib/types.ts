// Shared types for FlickFlix — see docs/TECH.md and docs/ARCHITECTURE.md

export type MediaKind = 'Movies' | 'TV'
/** TV only, host-side: continue watching (started shows) or new (unstarted shows). */
export type TvMode = 'continue' | 'new'
export type ListSize = 'all' | '10' | '20' | '50'
export type Role = 'host' | 'guest'

export interface MediaItem {
  id: string
  title: string
  year: string
  runtimeMins: number | null
  rating: number | null // CommunityRating
  official: string | null // OfficialRating (PG-13 etc.)
  genres: string[]
  overview: string
  kind: 'Movie' | 'Series'
  seriesName?: string // TV: show name; title is the episode name
  seasonEpisode?: string // e.g. "S2 E4"
}

export interface Swipe {
  itemId: string
  yes: boolean
  index: number // per-player swipe log index, for resync
}

export interface Player {
  peerId: string
  name: string
  isHost: boolean
  swiped: number
  total: number
  done: boolean
  connected: boolean
}

// stage machine inside the session (host-authoritative, broadcast via `phase`)
export type Stage =
  | 'lobby'
  | 'swiping'
  | 'matches' // live delta results, waiting for everyone / host to advance
  | 'round' // elimination round (re-swipe or tap-to-keep by pool size)
  | 'faceoff' // final two, each player votes
  | 'coinflip' // tied face-off: brief shared interstitial before the reveal
  | 'winner'
  | 'nomatch' // nobody agreed on anything

export interface PhaseMsg {
  stage: Stage
  roundN: number
  pool: string[] // item ids in play for the current stage
  matches: string[] // live combined yes-from-everyone list
  winnerId?: string
  runnersUp?: string[] // elimination order, latest cut first
  locked: boolean // room locked to late joiners (elimination started)
  /**
   * Host-incremented broadcast counter. Guests ignore any phase older than the
   * newest one they have applied, so a slow in-flight resync reply can never
   * drag a guest back to a stage the host has already left.
   */
  seq: number
}

export interface RosterMsg {
  players: { peerId: string; name: string; isHost: boolean; swiped: number; total: number; done: boolean }[]
  locked: boolean
}

export interface ListMsg {
  kind: MediaKind
  items: MediaItem[]
}

export interface ProgressMsg {
  swiped: number
  total: number
  done: boolean
}

export interface KeepMsg {
  roundN: number
  keptIds: string[]
  done: boolean
}

export interface VoteMsg {
  itemId: string
}

export interface ResyncReq {
  lastIndex: number // last swipe-log index this peer already has (its own log)
  haveList: boolean
}

export interface ResyncRes {
  ok: boolean
  reason?: 'locked' | 'unknown'
  phase?: PhaseMsg
  roster?: RosterMsg
  titles?: ListMsg
}

/** How the saved token was obtained: a name/password sign-in, or a server API key. */
export type AuthMode = 'password' | 'apikey'

export interface SavedLibrary {
  serverUrl: string
  username: string
  token: string
  userId: string
  deviceId: string
  /** Absent on libraries saved before API keys existed — read those as 'password'. */
  authMode?: AuthMode
}

export interface SessionSnapshot {
  savedAt: number
  code: string
  role: Role
  name: string
  kind: MediaKind
  titles: MediaItem[]
  myLog: Swipe[]
  // host-only: everyone's logs + computed round state (source of truth)
  hostLogs?: Record<string, Swipe[]> // keyed by player name (stable across reconnects)
  phase: PhaseMsg
  keeps?: Record<string, { roundN: number; keptIds: string[]; done: boolean }>
  votes?: Record<string, string>
  elimHistory?: string[][] // ids cut per round, for runners-up
}
