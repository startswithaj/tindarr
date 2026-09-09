// Single reactive store (Svelte 5 runes) + session state machine.
// Host and guest run the same machine; `role` gates host-only transitions.
// Host is authoritative (A2): it holds every player's swipe log, computes
// matches/rounds, and broadcasts `phase`. Guests apply `phase` verbatim.

import * as jf from './jellyfin'
import * as game from './game'
import * as store from './storage'
import { connect, relaysHealthy, relayStatus, kickRelays, type P2PRoom } from './p2p'
import type {
  ListSize,
  KeepMsg,
  MediaItem,
  MediaKind,
  PhaseMsg,
  Player,
  ResyncReq,
  ResyncRes,
  Role,
  SavedLibrary,
  SessionSnapshot,
  Stage,
  Swipe,
  TvMode,
  VoteMsg,
} from './types'

export type Screen = 'home' | 'lobby' | 'swipe' | 'results'

interface UIState {
  screen: Screen
  role: Role
  code: string
  name: string
  kind: MediaKind
  listSize: ListSize
  library: SavedLibrary | null
  titles: MediaItem[]
  posters: Record<string, string> // itemId -> object URL
  players: Record<string, Player> // by peerId
  myLog: Swipe[]
  myKeeps: string[] // current round selection
  myKeepsDone: boolean
  myVote: string | null
  phase: PhaseMsg
  // banners / errors
  joinError: string
  joinErrorDetail: string // diagnostic line under the friendly join error
  codeClash: boolean
  waitingForHost: boolean
  partnerLeft: string // "X left the session"
  sessionLocked: boolean // late joiner bounced: "session in progress"
  /** live relay/room health, probed every few seconds while a room is open */
  relayState: 'live' | 'reconnecting' | 'down'
  connecting: boolean
  resume: SessionSnapshot | null // resume banner data
  homeEntry: 'home' | 'signin' // where the home screen opens (host "Start new" → signin)
  toast: string
}

const initialPhase = (): PhaseMsg => ({
  stage: 'lobby',
  roundN: 0,
  pool: [],
  matches: [],
  locked: false,
  seq: 0,
})

export const S: UIState = $state({
  screen: 'home',
  role: 'host',
  code: '',
  name: store.loadName(),
  kind: 'Movies',
  listSize: 'all',
  library: store.loadLibrary(),
  titles: [],
  posters: {},
  players: {},
  myLog: [],
  myKeeps: [],
  myKeepsDone: false,
  myVote: null,
  phase: initialPhase(),
  joinError: '',
  joinErrorDetail: '',
  codeClash: false,
  waitingForHost: false,
  partnerLeft: '',
  sessionLocked: false,
  relayState: 'live',
  connecting: false,
  resume: store.loadSession(),
  homeEntry: 'home',
  toast: '',
})

// ---- non-reactive session internals ----
let room: P2PRoom | null = null
let hostPeerId: string | null = null
let posterBytes = new Map<string, Uint8Array>() // host: raw bytes for re-streaming
let hostLogs = new Map<string, Swipe[]>() // host: by player NAME (stable across reconnects)
let keeps = new Map<string, KeepMsg>() // host: by player name
let votes = new Map<string, string>() // host: by player name
let elimHistory: string[][] = [] // ids cut per round
let helloTimer: ReturnType<typeof setTimeout> | null = null
let relayTimer: ReturnType<typeof setInterval> | null = null
let relayDownStreak = 0
let lastPeerSeenAt = 0 // any signaling presence in the room (pre-hello)

const RELAY_ERROR_MSG =
  "Can't reach the connection service — check your internet and try again in a minute. " +
  "Connections between players don't work well over VPNs — if you're using one, try turning it off."

/**
 * Heartbeat while a room is open: probe relay-socket health every few
 * seconds and drive `S.relayState`:
 *   live         — at least one relay socket open (room answerable)
 *   reconnecting — first bad probes; Trystero is being nudged to reconnect
 *   down         — several consecutive bad probes (~9s): players can't join
 * Every failed probe actively kicks the relay reconnection, so recovery is
 * attempted, not just displayed. Tab re-focus/wake probes immediately and,
 * for a healthy host, re-announces the room so pending joiners get answered
 * without waiting for the next natural exchange.
 */
function probeRelays() {
  if (relaysHealthy()) {
    relayDownStreak = 0
    S.relayState = 'live'
  } else {
    kickRelays()
    relayDownStreak++
    S.relayState = relayDownStreak >= 3 ? 'down' : 'reconnecting'
  }
}

function onWake() {
  if (document.visibilityState !== 'visible') return
  probeRelays()
  // A host phone waking from lock re-announces straight away: hello for
  // anyone waiting on the handshake, roster + phase so their UI catches up.
  if (S.role === 'host' && room && relaysHealthy()) {
    room.sendHello({ name: myName(), isHost: true })
    broadcastRoster()
    room.sendPhase($state.snapshot(S.phase) as PhaseMsg)
  }
  // A guest phone waking from lock: the data channel may have died silently
  // while it slept and the host may have marked it gone. Re-announce and pull
  // the current phase, replaying anything the host missed (swipes, keeps, vote).
  if (S.role === 'guest' && room && hostPeerId) {
    room.sendHello({ name: myName(), isHost: false }, hostPeerId)
    void requestResyncFromHost()
  }
}

/**
 * How long the host keeps counting a dropped player as present. Locking a
 * phone tears the WebRTC connection down for a few seconds; a player who is
 * still gone after this is treated as having left, so the others aren't
 * stuck waiting on them.
 */
export const DISCONNECT_GRACE_MS = 30_000

function startRelayWatch() {
  if (relayTimer) return
  relayDownStreak = 0
  relayTimer = setInterval(probeRelays, 3000)
  document.addEventListener('visibilitychange', onWake)
  window.addEventListener('focus', onWake)
}

function stopRelayWatch() {
  if (relayTimer) clearInterval(relayTimer)
  relayTimer = null
  relayDownStreak = 0
  S.relayState = 'live'
  document.removeEventListener('visibilitychange', onWake)
  window.removeEventListener('focus', onWake)
}

/** How long a joining guest waits for the host before calling the code dead. */
export const JOIN_TIMEOUT_MS = 45_000

export const itemById = (id: string): MediaItem | undefined => S.titles.find((d) => d.id === id)

// ------------------------------------------------------------------
// helpers
// ------------------------------------------------------------------

function myName(): string {
  if (!S.name.trim()) {
    // The host is unambiguous in the room, so an unnamed host is just "Host".
    // Unnamed guests still get an animal, which keeps several of them apart.
    S.name = S.role === 'host' ? 'Host' : game.randomAnimalName()
    store.saveName(S.name)
  }
  return S.name.trim()
}

function persist() {
  if (!S.code) return
  store.saveSession({
    savedAt: Date.now(),
    code: S.code,
    role: S.role,
    name: S.name,
    kind: S.kind,
    titles: $state.snapshot(S.titles) as MediaItem[],
    myLog: $state.snapshot(S.myLog) as Swipe[],
    hostLogs: S.role === 'host' ? Object.fromEntries(hostLogs) : undefined,
    phase: $state.snapshot(S.phase) as PhaseMsg,
    keeps: S.role === 'host' ? Object.fromEntries(keeps) : undefined,
    votes: S.role === 'host' ? Object.fromEntries(votes) : undefined,
    elimHistory,
  })
}

function upsertPlayer(peerId: string, patch: Partial<Player> & { name: string }) {
  // A peer that refreshes comes back with a brand new Trystero id, which would
  // otherwise leave its old seat sitting in the room for ever. Swipe logs,
  // keeps and votes are all keyed by name precisely so they survive that, so
  // the seat follows the name too: retire any disconnected entry for this
  // person and carry its progress across to the new id.
  const stale = Object.values(S.players).find(
    (p) => p.peerId !== peerId && p.name === patch.name && !p.connected,
  )
  if (stale) delete S.players[stale.peerId]
  const existing = S.players[peerId] ?? (stale ? { ...stale, peerId } : undefined)
  const defaults = {
    isHost: false,
    swiped: 0,
    total: S.titles.length,
    done: false,
    connected: true,
  }
  // Whatever the old seat said, a peer we are hearing from right now is
  // connected — a phone waking from lock keeps its Trystero id, so `existing`
  // is its own stale `connected: false` entry.
  S.players[peerId] = { ...defaults, ...existing, ...patch, peerId, connected: true, disconnectedAt: undefined }
}

/** Any message from a peer proves it is alive: clear a stale disconnect. */
function touchPlayer(peerId: string) {
  const p = S.players[peerId]
  if (p && !p.connected) {
    p.connected = true
    p.disconnectedAt = undefined
  }
}

function rosterMsg() {
  return {
    players: Object.values(S.players).map((p) => ({
      peerId: p.peerId,
      name: p.name,
      isHost: p.isHost,
      swiped: p.swiped,
      total: p.total,
      done: p.done,
    })),
    locked: S.phase.locked,
  }
}

function broadcastRoster() {
  room?.sendRoster(rosterMsg())
}

function broadcastPhase() {
  S.phase.seq = (S.phase.seq ?? 0) + 1
  room?.sendPhase($state.snapshot(S.phase) as PhaseMsg)
  persist()
}

function screenForStage(stage: Stage): Screen {
  if (stage === 'lobby') return 'lobby'
  if (stage === 'swiping') return 'swipe'
  return 'results'
}

function setPoster(id: string, bytes: ArrayBuffer | Uint8Array) {
  const old = S.posters[id]
  if (old) URL.revokeObjectURL(old)
  S.posters[id] = URL.createObjectURL(new Blob([bytes instanceof Uint8Array ? (bytes as any) : new Uint8Array(bytes)], { type: 'image/jpeg' }))
}

// ------------------------------------------------------------------
// connection + shared handlers
// ------------------------------------------------------------------

function openRoom(code: string) {
  S.code = code
  room = connect(code, {
    onPeerJoin(peerId) {
      lastPeerSeenAt = Date.now() // someone is in this room, host or not
      // announce ourselves to the newcomer
      room?.sendHello({ name: myName(), isHost: S.role === 'host' }, peerId)
    },
    onPeerLeave(peerId) {
      const p = S.players[peerId]
      if (p) {
        p.connected = false
        p.disconnectedAt = Date.now()
      }
      if (peerId === hostPeerId) S.waitingForHost = true
      // A locked phone drops its connection for a few seconds and comes back.
      // The host keeps waiting for that player through the grace period and
      // only then rechecks whether everyone still here is done.
      if (S.role === 'host') setTimeout(hostRecheckQuorum, DISCONNECT_GRACE_MS + 50)
    },
    onHello(msg, peerId) {
      if (msg.isHost) {
        if (S.role === 'host') {
          // two hosts in one code — collision, don't prevent, detect (ARCHITECTURE.md)
          S.codeClash = true
          return
        }
        hostFound(peerId)
        upsertPlayer(peerId, { name: msg.name, isHost: true })
        // (re)joining guest: ask the host for everything we missed
        requestResyncFromHost()
        return
      }
      // guest hello
      if (
        S.role === 'host' &&
        S.phase.locked &&
        S.phase.stage !== 'lobby' &&
        S.phase.stage !== 'swiping' &&
        !hostLogs.has(msg.name)
      ) {
        // Locked room and a brand-new latecomer: refuse BEFORE any admission.
        // Adding them to the roster (or broadcasting it) would half-admit them
        // — they'd land in a dead lobby. Their resync request gets the formal
        // "locked" refusal, which routes them home with the message.
        return
      }
      upsertPlayer(peerId, { name: msg.name })
      if (S.role === 'host') hostOnGuestHello(msg.name, peerId)
    },
    onRoster(msg) {
      if (S.role === 'host') return
      const next: Record<string, Player> = {}
      for (const p of msg.players) {
        next[p.peerId] = { ...p, connected: true }
        if (p.isHost) hostFound(p.peerId)
      }
      // keep ourselves in the list even if the host's roster lags
      S.players = next
      S.phase.locked = msg.locked
    },
    onList(msg) {
      if (S.role === 'host') return
      S.kind = msg.kind
      S.titles = msg.items
      persist()
    },
    onPoster(bytes, itemId) {
      if (itemId) setPoster(itemId, bytes)
    },
    onSwipe(msg, peerId) {
      if (S.role !== 'host') return
      touchPlayer(peerId)
      const name = S.players[peerId]?.name
      if (name) hostRecordSwipe(name, msg)
    },
    onProgress(msg, peerId) {
      touchPlayer(peerId)
      const p = S.players[peerId]
      if (p) {
        p.swiped = msg.swiped
        p.total = msg.total
        p.done = msg.done
      }
      if (S.role === 'host') {
        broadcastRoster()
        hostMaybeAutoAdvance()
      }
    },
    onPhase(msg, peerId) {
      if (S.role === 'host' || peerId !== hostPeerId) return
      applyPhase(msg)
    },
    onKeep(msg, peerId) {
      if (S.role !== 'host') return
      touchPlayer(peerId)
      const name = S.players[peerId]?.name
      if (name) hostRecordKeep(name, msg)
    },
    onVote(msg, peerId) {
      if (S.role !== 'host') return
      touchPlayer(peerId)
      const name = S.players[peerId]?.name
      if (name) hostRecordVote(name, msg)
    },
    onBye(msg, peerId) {
      S.partnerLeft = `${msg.name} left the session`
      delete S.players[peerId]
      if (S.role === 'host') broadcastRoster()
    },
    onResyncRequest(req, peerId): ResyncRes {
      if (S.role !== 'host') return { ok: false, reason: 'unknown' }
      touchPlayer(peerId)
      return hostAnswerResync(req, peerId)
    },
    onJoinError(details) {
      const st = relayStatus()
      S.joinError = RELAY_ERROR_MSG
      S.joinErrorDetail = `Join errored at the relay · ${st.detail || 'no relay sockets'}`
      S.connecting = false
      console.error('[tindarr] join error from relay layer', { details, relays: st })
    },
  })
  startRelayWatch()
}

/**
 * The host has answered — the code is good. Cancels the dead-code timer and,
 * for a guest still waiting on the home screen, opens the lobby.
 */
function hostFound(peerId: string) {
  hostPeerId = peerId
  S.waitingForHost = false
  S.connecting = false
  if (helloTimer) {
    clearTimeout(helloTimer)
    helloTimer = null
  }
  if (S.role === 'guest' && S.screen === 'home') S.screen = 'lobby'
}

function applyPhase(msg: PhaseMsg) {
  // Out-of-order delivery: a resync reply sent before the host started can
  // land after the `swiping` broadcast. Older phases are dropped.
  if ((msg.seq ?? 0) < (S.phase.seq ?? 0)) return
  const prevStage = S.phase.stage
  const prevRound = S.phase.roundN
  S.phase = msg
  // Consecutive rounds arrive as 'round' → 'round' (no stage change), so the
  // per-round selection must reset whenever the round number moves too —
  // otherwise a guest enters round n+1 already "locked in" and waits forever.
  if (msg.stage === 'round' && (msg.stage !== prevStage || msg.roundN !== prevRound)) {
    S.myKeeps = []
    S.myKeepsDone = false
  }
  if (msg.stage !== prevStage) {
    if (msg.stage === 'faceoff') S.myVote = null
    // guests mid-titles must not be yanked into results they can't see yet;
    // the results gate in the UI handles visibility, but keep the screen sane.
    S.screen = screenForStage(msg.stage)
    if (msg.stage === 'swiping' && S.screen !== 'swipe') S.screen = 'swipe'
    // A late joiner can arrive while the host already sits on matches (joining
    // stays open until elimination locks the room). They still have their own
    // titles to swipe, so land them on the swipe screen, not the gated results.
    if (msg.stage === 'matches' && !iAmDone()) S.screen = 'swipe'
  }
  persist()
}

// ------------------------------------------------------------------
// host logic
// ------------------------------------------------------------------

async function hostOnGuestHello(name: string, peerId: string) {
  if (!room) return
  const late = S.phase.stage !== 'lobby' && S.phase.stage !== 'swiping'
  broadcastRoster()
  if (S.phase.locked && late && !hostLogs.has(name)) {
    // room locked — resync request from them will be refused
    return
  }
  if (!hostLogs.has(name)) {
    // Brand-new player (not a reconnect): register an empty swipe log right
    // away so matches immediately require their yes too, and recompute so
    // everyone's results reflect the new requirement.
    hostLogs.set(name, [])
    hostRecomputeMatches()
  }
  if (S.phase.stage !== 'lobby') {
    // mid-swipe (re)joiner: ship titles + posters + phase
    await room.sendList({ kind: S.kind, items: $state.snapshot(S.titles) as MediaItem[] }, peerId)
    room.sendPhase($state.snapshot(S.phase) as PhaseMsg, peerId)
    streamPosters(peerId)
  }
}

function hostRecordSwipe(name: string, s: Swipe) {
  const log = hostLogs.get(name) ?? []
  if (s.index < log.length) return // duplicate replay
  log.push(s)
  hostLogs.set(name, log)
  hostRecomputeMatches()
  persist()
}

function hostRecomputeMatches() {
  const logs = [...hostLogs.values()]
  S.phase.matches = game.computeMatches(S.titles, logs)
  if (S.phase.stage === 'swiping' || S.phase.stage === 'matches') {
    broadcastPhase() // live delta results — matches appear as swipes stream in
  }
}

/** Players whose answer the host is still waiting on: connected, or dropped within the grace period. */
function quorumPlayers(): Player[] {
  const now = Date.now()
  return Object.values(S.players).filter(
    (p) => p.connected || (p.disconnectedAt !== undefined && now - p.disconnectedAt < DISCONNECT_GRACE_MS),
  )
}

/**
 * A session needs someone besides the host. Until a second player has joined
 * there is nothing to match against, so the host waits on the swipe screen
 * instead of running matches and elimination rounds against themselves.
 */
function hasCompany(): boolean {
  return Object.keys(S.players).length >= 2
}

function allPlayersDone(): boolean {
  const ps = quorumPlayers()
  return hasCompany() && ps.length > 0 && ps.every((p) => p.done)
}

/** Re-evaluate every stage's "is everyone in?" check after a player drops for good. */
function hostRecheckQuorum() {
  if (S.role !== 'host') return
  if (S.phase.stage === 'swiping' || S.phase.stage === 'matches') hostMaybeAutoAdvance()
  else if (S.phase.stage === 'round') hostMaybeFinishRound()
  else if (S.phase.stage === 'faceoff') hostMaybeFinishFaceoff()
}

/** How long the Preliminary-matches view stays up before the round auto-starts. */
export const MATCHES_BEAT_MS = 4000

let matchesTimer: ReturnType<typeof setTimeout> | null = null

/**
 * The first elimination starts itself, exactly like every later round does
 * (hostFinishRound chains rounds and the face-off with no button). The
 * matches view gets a short beat on screen first so it doesn't just flash
 * away. Idempotent: one pending timer, and the timer re-checks the world
 * before advancing (a late joiner mid-beat cancels the advance until they
 * finish too).
 */
function hostScheduleMatchesAdvance() {
  if (matchesTimer) return
  matchesTimer = setTimeout(() => {
    matchesTimer = null
    if (S.role !== 'host' || S.phase.stage !== 'matches') return
    if (!allPlayersDone()) return // someone new appeared mid-beat — wait for them
    hostAdvanceFromMatches()
  }, MATCHES_BEAT_MS)
}

function hostMaybeAutoAdvance() {
  if (S.role !== 'host') return
  if (S.phase.stage === 'swiping' && allPlayersDone()) {
    S.phase.stage = 'matches'
    broadcastPhase()
    S.screen = 'results'
    hostScheduleMatchesAdvance()
    return
  }
  // straggler/late-joiner finished while the matches beat was already over
  if (S.phase.stage === 'matches' && allPlayersDone()) hostScheduleMatchesAdvance()
}

/** Host override for stragglers: jump to matches without waiting for everyone. */
export function hostForceMatches() {
  if (S.role !== 'host' || S.phase.stage !== 'swiping' || !hasCompany()) return
  S.phase.stage = 'matches'
  broadcastPhase()
  S.screen = 'results'
  hostScheduleMatchesAdvance()
}

/** Host override for stragglers, and the explicit "start round" button. */
export function hostAdvanceFromMatches() {
  if (S.role !== 'host') return
  const matches = S.phase.matches
  if (matches.length === 0) {
    S.phase.stage = 'nomatch'
    broadcastPhase()
    return
  }
  if (matches.length === 1) {
    hostDeclareWinner(matches[0], [])
    return
  }
  S.phase.locked = true // elimination starts — room locks to latecomers
  if (matches.length <= 2) {
    S.phase.stage = 'faceoff'
    S.phase.pool = [...matches]
    votes.clear()
    S.myVote = null
    broadcastPhase()
    return
  }
  hostStartRound([...matches], 1)
}

function hostStartRound(pool: string[], roundN: number) {
  keeps.clear()
  S.myKeeps = []
  S.myKeepsDone = false
  S.phase.stage = 'round'
  S.phase.roundN = roundN
  S.phase.pool = pool
  broadcastPhase()
  S.screen = 'results'
}

function hostRecordKeep(name: string, msg: KeepMsg) {
  if (msg.roundN !== S.phase.roundN) return
  keeps.set(name, msg)
  persist()
  hostMaybeFinishRound()
}

function hostMaybeFinishRound() {
  if (S.phase.stage !== 'round') return
  const activeNames = quorumPlayers().map((p) => p.name)
  const allIn = activeNames.length > 0 && activeNames.every((n) => keeps.get(n)?.done)
  if (allIn) hostFinishRound()
}

function hostFinishRound() {
  const pool = S.phase.pool
  const survivors = game.computeSurvivors(
    pool,
    [...keeps.values()].map((k) => k.keptIds),
  )
  elimHistory.push(pool.filter((id) => !survivors.includes(id)))
  if (survivors.length === 1) {
    hostDeclareWinner(survivors[0], runnersUpList(null))
    return
  }
  if (survivors.length <= 2) {
    S.phase.stage = 'faceoff'
    S.phase.pool = survivors
    votes.clear()
    S.myVote = null
    broadcastPhase()
    return
  }
  hostStartRound(survivors, S.phase.roundN + 1)
}

function hostRecordVote(name: string, msg: VoteMsg) {
  if (S.phase.stage !== 'faceoff') return
  votes.set(name, msg.itemId)
  persist()
  hostMaybeFinishFaceoff()
}

function hostMaybeFinishFaceoff() {
  if (S.phase.stage !== 'faceoff') return
  const activeNames = quorumPlayers().map((p) => p.name)
  if (activeNames.length > 0 && activeNames.every((n) => votes.has(n))) {
    const { winner, tie } = game.computeFaceoffWinner(S.phase.pool, [...votes.values()])
    const loser = S.phase.pool.find((id) => id !== winner) ?? null
    if (tie) hostStartCoinflip(winner, loser)
    else hostDeclareWinner(winner, runnersUpList(loser))
  }
}

/** ~how long the coin-flip interstitial stays up before the reveal. */
export const COINFLIP_MS = 2600

/**
 * Tied face-off: the flip is decided HERE, once, and carried in the phase so
 * every player (and a host refresh mid-flip) resolves to the same winner. The
 * interstitial is what everyone watches while the timer runs.
 */
function hostStartCoinflip(winner: string, loser: string | null) {
  S.phase.stage = 'coinflip'
  S.phase.winnerId = winner // decided now; revealed after the interstitial
  broadcastPhase()
  S.screen = 'results'
  setTimeout(() => {
    // stage may have moved on (host reset / new session) — only reveal if not
    if (S.phase.stage === 'coinflip' && S.phase.winnerId === winner) {
      hostDeclareWinner(winner, runnersUpList(loser))
    }
  }, COINFLIP_MS)
}

/** Face-off loser first, then titles cut in later rounds before earlier ones. */
function runnersUpList(faceoffLoser: string | null): string[] {
  const out: string[] = []
  if (faceoffLoser) out.push(faceoffLoser)
  for (let i = elimHistory.length - 1; i >= 0; i--) out.push(...elimHistory[i])
  return out
}

function hostDeclareWinner(winnerId: string, runnersUp: string[]) {
  S.phase.stage = 'winner'
  S.phase.winnerId = winnerId
  S.phase.runnersUp = runnersUp
  broadcastPhase()
  S.screen = 'results'
}

function hostAnswerResync(req: ResyncReq, peerId: string): ResyncRes {
  const name = S.players[peerId]?.name
  const late = S.phase.locked && (!name || !hostLogs.has(name))
  if (late) return { ok: false, reason: 'locked' } // once elimination starts the room locks
  const res: ResyncRes = {
    ok: true,
    phase: $state.snapshot(S.phase) as PhaseMsg,
    roster: rosterMsg(),
  }
  if (!req.haveList) res.titles = { kind: S.kind, items: $state.snapshot(S.titles) as MediaItem[] }
  if (!req.haveList) streamPosters(peerId)
  return res
}

async function streamPosters(target?: string) {
  if (!room) return
  // lazy-stream in titles order so swiping can start before all images arrive
  for (const item of S.titles) {
    const bytes = posterBytes.get(item.id)
    if (!bytes || !room) continue
    try {
      await room.sendPoster(item.id, bytes, target)
    } catch {
      // peer gone mid-stream — the resync path will retry for them
      return
    }
  }
}

// ------------------------------------------------------------------
// public actions — home / create flow
// ------------------------------------------------------------------

export async function signIn(serverUrl: string, username: string, password: string) {
  const lib = await jf.authenticate(serverUrl, username, password)
  S.library = lib
  store.saveLibrary(lib)
}

/** Unwatched movie / show counts for the pick-a-type step. */
export async function availableCounts(): Promise<{ movies: number | null; tv: number | null }> {
  if (!S.library) return { movies: null, tv: null }
  return jf.countAvailable(S.library)
}

export function forgetLibrary() {
  S.library = null
  store.clearLibrary()
}

export async function createRoom(
  kind: MediaKind,
  listSize: ListSize,
  tvMode: TvMode = 'continue',
): Promise<void> {
  if (!S.library) throw new Error('Sign in to your Jellyfin server first.')
  S.kind = kind
  S.listSize = listSize
  const items =
    kind === 'Movies'
      ? await jf.fetchUnwatchedMovies(S.library)
      : tvMode === 'new'
        ? await jf.fetchNewShows(S.library)
        : await jf.fetchNextUp(S.library)
  if (items.length === 0) throw new Error('No unwatched titles found')
  S.titles = game.buildList(items, listSize)
  // "new show" items get their concrete first-episode tag; done after the cut
  // to size so it's one cheap lookup per title actually in the session
  if (kind === 'TV' && tvMode === 'new') await jf.annotateFirstEpisodes(S.library, S.titles)
  S.role = 'host'
  S.myLog = []
  hostLogs = new Map([[myName(), []]])
  keeps.clear()
  votes.clear()
  elimHistory = []
  S.phase = initialPhase()
  // No start gate: opening the room *is* the start. The host begins choosing
  // straight away and anyone who connects later is dropped into the same
  // stage on arrival (see hostOnGuestHello).
  S.phase.stage = 'swiping'
  S.phase.pool = S.titles.map((t) => t.id)
  const code = game.makeRoomCode()
  openRoom(code)
  upsertPlayer(room!.selfId, { name: myName(), isHost: true })
  // The host lands on the Room screen first — code + share front and center
  // so they can hand the code out — and taps through to choosing themselves.
  // Guests still start choosing immediately on join.
  S.screen = 'lobby'
  persist()
  void hostFetchPosters()
}

async function hostFetchPosters() {
  if (!S.library) return
  for (const item of S.titles) {
    if (posterBytes.has(item.id)) continue
    const blob = await jf.fetchPosterBlob(S.library, item.id)
    if (!blob) continue
    const bytes = new Uint8Array(await blob.arrayBuffer())
    posterBytes.set(item.id, bytes)
    setPoster(item.id, bytes)
  }
}

export function joinRoomWithCode(rawCode: string) {
  const code = rawCode.trim().toUpperCase()
  if (!game.isValidCode(code)) {
    S.joinError = "That code isn't active — double-check it or ask for a new one"
    return
  }
  S.joinError = ''
  S.joinErrorDetail = ''
  S.role = 'guest'
  S.myLog = []
  S.phase = initialPhase()
  S.connecting = true
  openRoom(code)
  upsertPlayer(room!.selfId, { name: myName(), isHost: false })
  // No host answer within the window → dead code. Trystero's relay handshake
  // plus ICE regularly takes ~20s on a real network, so this window has to be
  // generous: cutting it short kills good rooms. The guest waits here on the
  // home screen (where this error is actually visible) and only moves to the
  // lobby once the host has answered — see hostFound().
  lastPeerSeenAt = 0
  helloTimer = setTimeout(() => {
    if (!hostPeerId) {
      // Three different failures end up here, and they need different advice:
      // 1) relays unreachable (rate-limit / offline / backoff),
      // 2) relay fine, a peer was PRESENT in the room but never answered the
      //    hello — classic backgrounded/locked host phone,
      // 3) relay fine and the room is simply empty — dead code.
      const st = relayStatus()
      const secs = Math.round(JOIN_TIMEOUT_MS / 1000)
      const sawPeer = lastPeerSeenAt > 0
      if (!st.healthy) {
        S.joinError = RELAY_ERROR_MSG
        S.joinErrorDetail = `Relay unreachable · ${st.detail || 'no relay sockets attempted'}`
      } else if (sawPeer) {
        S.joinError = "Found the room, but the host isn't responding — ask them to open Tindarr"
        S.joinErrorDetail = `Relay connected (${st.open.join(', ')}) · a peer was seen ${Math.round((Date.now() - lastPeerSeenAt) / 1000)}s ago · no host answer in ${secs}s`
      } else {
        S.joinError = "That code isn't active — double-check it or ask for a new one"
        S.joinErrorDetail = `Relay connected (${st.open.join(', ')}) · no answer from the host in ${secs}s`
      }
      console.error('[tindarr] join failed', {
        code,
        relays: st,
        sawPeer,
        lastPeerSeenAt,
        timeoutMs: JOIN_TIMEOUT_MS,
      })
      S.connecting = false
      leaveQuietly()
      // The failed attempt set S.code; clear it or the app still counts as
      // "in a session" — which, among other things, permanently hides the
      // resume banner on the home screen.
      S.code = ''
    }
  }, JOIN_TIMEOUT_MS)
}

async function requestResyncFromHost() {
  if (!room || !hostPeerId) return
  try {
    const res = await room.requestResync(
      { lastIndex: S.myLog.length - 1, haveList: S.titles.length > 0 },
      hostPeerId,
    )
    S.connecting = false
    if (!res.ok) {
      if (res.reason === 'locked') {
        S.sessionLocked = true // "session in progress"
        S.joinErrorDetail = 'Join rejected by the host: session locked (elimination already started)'
        console.error('[tindarr] join rejected: session locked', { code: S.code })
        leaveQuietly()
        S.code = '' // join refused — we are not in this session (see above)
        // the hello handshake may have already moved us to the lobby — go back
        // to home, where the "Session in progress" message actually renders
        S.players = {}
        S.titles = []
        S.screen = 'home'
      }
      return
    }
    if (res.titles) {
      S.kind = res.titles.kind
      S.titles = res.titles.items
    }
    if (res.roster) {
      for (const p of res.roster.players) upsertPlayer(p.peerId, p)
      S.phase.locked = res.roster.locked
    }
    if (res.phase) applyPhase(res.phase)
    if (S.phase.stage === 'lobby') S.screen = 'lobby'
    // replay any swipes the host missed from us
    for (const s of S.myLog) room.sendSwipe(s, hostPeerId)
    sendMyProgress()
    // ...and the round keep / face-off vote too: those are sent once, and a
    // send into a connection a locked phone had already lost is silently
    // dropped. applyPhase above already cleared them if the stage moved on.
    if (S.phase.stage === 'round' && S.myKeepsDone) {
      room.sendKeep(
        { roundN: S.phase.roundN, keptIds: $state.snapshot(S.myKeeps) as string[], done: true },
        hostPeerId,
      )
    }
    if (S.phase.stage === 'faceoff' && S.myVote) room.sendVote({ itemId: S.myVote }, hostPeerId)
    persist()
  } catch {
    S.connecting = false
    // host unreachable — the waiting banner covers this
  }
}

// ------------------------------------------------------------------
// public actions — lobby / swiping
// ------------------------------------------------------------------

function sendMyProgress() {
  const total = S.titles.length
  const decided = game.decisionsOf(S.myLog).size
  const done = decided >= total
  const me = room ? S.players[room.selfId] : undefined
  if (me) {
    me.swiped = decided
    me.total = total
    me.done = done
  }
  room?.sendProgress({ swiped: decided, total, done })
  if (S.role === 'host') {
    broadcastRoster()
    hostMaybeAutoAdvance()
  }
}

export function swipeCurrent(itemId: string, yes: boolean) {
  const s: Swipe = { itemId, yes, index: S.myLog.length }
  S.myLog.push(s)
  if (S.role === 'host') {
    hostRecordSwipe(myName(), s)
  } else if (hostPeerId) {
    room?.sendSwipe(s, hostPeerId)
  }
  sendMyProgress()
  persist()
}

export function myDecisions(): Map<string, boolean> {
  return game.decisionsOf(S.myLog)
}

export function iAmDone(): boolean {
  return S.titles.length > 0 && game.decisionsOf(S.myLog).size >= S.titles.length
}

// ------------------------------------------------------------------
// public actions — rounds / face-off
// ------------------------------------------------------------------

export function toggleKeep(itemId: string) {
  const quota = game.keepQuota(S.phase.pool.length)
  const i = S.myKeeps.indexOf(itemId)
  if (i >= 0) S.myKeeps.splice(i, 1)
  else if (S.myKeeps.length < quota) S.myKeeps.push(itemId)
  else return false
  return true
}

export function lockInKeeps() {
  S.myKeepsDone = true
  const msg: KeepMsg = {
    roundN: S.phase.roundN,
    keptIds: $state.snapshot(S.myKeeps) as string[],
    done: true,
  }
  if (S.role === 'host') hostRecordKeep(myName(), msg)
  else if (hostPeerId) room?.sendKeep(msg, hostPeerId)
  persist()
}

export function castVote(itemId: string) {
  S.myVote = itemId
  if (S.role === 'host') hostRecordVote(myName(), { itemId })
  else if (hostPeerId) room?.sendVote({ itemId }, hostPeerId)
}

export { hostMaybeAutoAdvance, hasCompany }

// ------------------------------------------------------------------
// resume / leave
// ------------------------------------------------------------------

export function resumeSession() {
  const snap = S.resume
  if (!snap) return
  S.resume = null
  S.role = snap.role
  S.name = snap.name
  S.kind = snap.kind
  S.titles = snap.titles
  S.myLog = snap.myLog
  S.phase = snap.phase
  hostLogs = new Map(Object.entries(snap.hostLogs ?? {}))
  keeps = new Map(Object.entries(snap.keeps ?? {}))
  votes = new Map(Object.entries(snap.votes ?? {}))
  elimHistory = snap.elimHistory ?? []
  openRoom(snap.code)
  upsertPlayer(room!.selfId, { name: myName(), isHost: snap.role === 'host' })
  if (snap.role === 'host') {
    // re-broadcast state from localStorage so guests come back to life
    void hostRefetchPosters()
    broadcastRoster()
    broadcastPhase()
    // a refresh mid-matches-beat loses the auto-advance timer — re-arm it
    if (S.phase.stage === 'matches' && allPlayersDone()) hostScheduleMatchesAdvance()
    // a refresh mid-coin-flip loses the reveal timer; the flip result is in
    // the snapshot's winnerId, so re-arm the reveal with the same outcome
    if (S.phase.stage === 'coinflip' && S.phase.winnerId) {
      const winner = S.phase.winnerId
      const loser = S.phase.pool.find((id) => id !== winner) ?? null
      setTimeout(() => {
        if (S.phase.stage === 'coinflip') hostDeclareWinner(winner, runnersUpList(loser))
      }, COINFLIP_MS)
    }
  } else {
    S.waitingForHost = true // until the host's hello arrives
  }
  // A resuming host lands on the Room screen (code + share + players) and
  // taps through to wherever they left off; guests resume where they were.
  S.screen = snap.role === 'host' ? 'lobby' : screenForStage(snap.phase.stage)
}

async function hostRefetchPosters() {
  if (S.library) await hostFetchPosters()
  void streamPosters()
}

export function dismissResume() {
  // A host starting over is heading for a new room, which needs their
  // Jellyfin library — drop them on the connect step. Guests go back to the
  // plain home screen with the join field.
  if (S.resume?.role === 'host') S.homeEntry = 'signin'
  S.resume = null
  store.clearSession()
}

function leaveQuietly() {
  room?.leave()
  room = null
  hostPeerId = null
  if (helloTimer) { clearTimeout(helloTimer); helloTimer = null }
  if (matchesTimer) { clearTimeout(matchesTimer); matchesTimer = null }
  stopRelayWatch()
}

/** "Start new" — notifies the partner ("X left the session") then resets. */
export function startNew() {
  room?.sendBye({ name: myName() })
  leaveQuietly()
  store.clearSession()
  posterBytes.clear()
  hostLogs.clear()
  keeps.clear()
  votes.clear()
  elimHistory = []
  Object.assign(S, {
    screen: 'home',
    role: 'host',
    code: '',
    titles: [],
    posters: {},
    players: {},
    myLog: [],
    myKeeps: [],
    myKeepsDone: false,
    myVote: null,
    phase: initialPhase(),
    joinError: '',
    joinErrorDetail: '',
    codeClash: false,
    waitingForHost: false,
    partnerLeft: '',
    sessionLocked: false,
    connecting: false,
    resume: null,
  })
}

export function setName(name: string) {
  S.name = name.trim()
  if (S.name) store.saveName(S.name)
}

export function showToast(msg: string) {
  S.toast = msg
  setTimeout(() => {
    if (S.toast === msg) S.toast = ''
  }, 2200)
}

// Dev only: this module owns live session state (the Trystero room, timers,
// swipe logs) in module scope. A Vite hot patch re-executes it as a SECOND
// instance while the room's handlers stay bound to the old one — a split-brain
// session that silently runs stale logic. Force a full page reload instead
// whenever this module (or anything it imports) changes.
if (import.meta.hot) {
  // (invalidate() only bubbles to the self-accepting Svelte components, which
  // happily hot-patch — a hard reload is the only safe option here)
  import.meta.hot.accept(() => window.location.reload())
}
