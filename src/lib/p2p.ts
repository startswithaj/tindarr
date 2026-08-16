// Trystero room wrapper + typed message protocol (docs/trystero-notes.md).
// Action ids are ≤ 12 chars and registered identically on every peer.

import { joinRoom, selfId, getRelaySockets, resumeRelayReconnection } from 'trystero'
import { roomIdFor } from './game'
import type {
  ListMsg,
  KeepMsg,
  PhaseMsg,
  ProgressMsg,
  ResyncReq,
  ResyncRes,
  RosterMsg,
  Swipe,
  VoteMsg,
} from './types'

export { selfId }

const APP_ID = 'tindarr'

// Signaling relays. Production uses Trystero's built-in public Nostr relay
// pool; `VITE_TRYSTERO_RELAYS` (comma-separated ws:// or wss:// urls) points
// the app at a specific relay instead, which is how the e2e suite gets
// deterministic, offline signaling. WebRTC itself is unaffected either way.
const relayUrls = (import.meta.env.VITE_TRYSTERO_RELAYS ?? '')
  .split(',')
  .map((u: string) => u.trim())
  .filter(Boolean)

// With no override, connect to more of the built-in public pool than the
// library default: individual public Nostr relays fail or rate-limit often
// enough that a small selection can leave zero working relays and every join
// errors. `redundancy` is how many relays from the pool get a socket.
const relayConfig = relayUrls.length
  ? { urls: relayUrls, redundancy: relayUrls.length }
  : { redundancy: 10 }

// ---- per-relay failure reasons ----
// Trystero has no structured error channel for relays: reasons only surface as
// `console.warn("Trystero: relay failure from wss://X - <reason>")` (gated by
// relayConfig.warnOnRelayFailure). Tap the warn channel to remember the last
// reason per relay URL, so join-error diagnostics can say *why* each relay is
// down instead of listing bare URLs. The warning still reaches the console.
const relayFailures = new Map<string, string>() // url -> short reason

/** Collapse raw relay chatter into a short, comparable category. */
function classifyFailure(raw: string): string {
  const r = raw.toLowerCase()
  if (/rate.?limit|too much|too fast|slow down|throttl/.test(r)) return 'rate-limited'
  if (/time.?out|timed out/.test(r)) return 'timed out'
  if (/refus|reject|forbidden|blocked|restricted|auth/.test(r)) return 'refused'
  if (/close|disconnect|unreachable|failed to connect|network/.test(r)) return 'unreachable'
  // unknown chatter: keep a trimmed version of what the relay actually said
  return raw.length > 48 ? `${raw.slice(0, 45)}…` : raw
}

const RELAY_WARN = /relay failure from (\S+) - (.*)/s
const origWarn = console.warn.bind(console)
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === 'string') {
    const m = RELAY_WARN.exec(args[0])
    if (m) relayFailures.set(m[1], classifyFailure(m[2]))
  }
  origWarn(...args)
}

/**
 * Signaling health: true while at least one relay websocket is open.
 * Public Nostr relays rate-limit aggressively; when they cut us off every
 * socket sits closed (or in reconnection backoff), and neither hosting nor
 * joining can work until they let us back in.
 */
export function relaysHealthy(): boolean {
  const sockets = getRelaySockets() as Record<string, WebSocket | undefined>
  const list = Object.values(sockets)
  if (list.length === 0) return false // nothing even attempted yet
  return list.some((ws) => ws?.readyState === WebSocket.OPEN)
}

/**
 * Nudge Trystero to re-establish dropped relay sockets right now. Its own
 * reconnection backs off (and pauses entirely in some backgrounded states), so
 * the health check calls this on every failed probe and on tab wake — calling
 * it while sockets are fine is a no-op.
 */
export function kickRelays(): void {
  try {
    resumeRelayReconnection()
  } catch {
    // best-effort — the next poll will try again
  }
}

/** Per-relay socket detail for diagnostics: which URLs, which are open. */
export function relayStatus(): {
  healthy: boolean
  open: string[]
  closed: string[]
  /** one line per relay with its state or last failure reason, e.g.
   *  "relay.damus.io — rate-limited · schnorr.me — timed out" */
  detail: string
} {
  const sockets = getRelaySockets() as Record<string, WebSocket | undefined>
  const open: string[] = []
  const closed: string[] = []
  const lines: string[] = []
  const host = (url: string) => url.replace(/^wss?:\/\//, '')
  for (const [url, ws] of Object.entries(sockets)) {
    if (ws?.readyState === WebSocket.OPEN) {
      open.push(url)
      lines.push(`${host(url)} — open`)
    } else {
      closed.push(url)
      const reason =
        relayFailures.get(url) ??
        (ws?.readyState === WebSocket.CONNECTING ? 'still connecting' : 'unreachable')
      lines.push(`${host(url)} — ${reason}`)
    }
  }
  return { healthy: open.length > 0, open, closed, detail: lines.join(' · ') }
}

interface SendOpts {
  target?: string
  metadata?: Record<string, unknown>
}

interface Action<T> {
  send: (data: T, opts?: SendOpts) => Promise<unknown>
  onMessage: ((data: T, ctx: { peerId: string; metadata?: Record<string, unknown> }) => void) | null
}

export interface HelloMsg {
  name: string
  isHost: boolean
}

export interface ByeMsg {
  name: string
}

export interface P2PHandlers {
  onPeerJoin?: (peerId: string) => void
  onPeerLeave?: (peerId: string) => void
  onHello?: (msg: HelloMsg, peerId: string) => void
  onRoster?: (msg: RosterMsg, peerId: string) => void
  onList?: (msg: ListMsg, peerId: string) => void
  onPoster?: (bytes: ArrayBuffer, itemId: string, peerId: string) => void
  onSwipe?: (msg: Swipe, peerId: string) => void
  onPhase?: (msg: PhaseMsg, peerId: string) => void
  onProgress?: (msg: ProgressMsg, peerId: string) => void
  onKeep?: (msg: KeepMsg, peerId: string) => void
  onVote?: (msg: VoteMsg, peerId: string) => void
  onBye?: (msg: ByeMsg, peerId: string) => void
  /** host side: answer a rejoining peer's resync request */
  onResyncRequest?: (req: ResyncReq, peerId: string) => ResyncRes | Promise<ResyncRes>
  onJoinError?: (details: unknown) => void
}

export interface P2PRoom {
  code: string
  selfId: string
  sendHello: (msg: HelloMsg, target?: string) => void
  sendRoster: (msg: RosterMsg, target?: string) => void
  sendList: (msg: ListMsg, target?: string) => Promise<unknown>
  sendPoster: (itemId: string, bytes: Uint8Array, target?: string) => Promise<unknown>
  sendSwipe: (msg: Swipe, target?: string) => void
  sendPhase: (msg: PhaseMsg, target?: string) => void
  sendProgress: (msg: ProgressMsg, target?: string) => void
  sendKeep: (msg: KeepMsg, target?: string) => void
  sendVote: (msg: VoteMsg, target?: string) => void
  sendBye: (msg: ByeMsg) => void
  requestResync: (req: ResyncReq, target: string, timeoutMs?: number) => Promise<ResyncRes>
  peers: () => string[]
  leave: () => void
}

export function connect(code: string, handlers: P2PHandlers): P2PRoom {
  // joinRoom twice with the same namespace returns the same room instance,
  // so reconnect-after-refresh is safe.
  const room = joinRoom(
    { appId: APP_ID, password: `flickflix-${code}`, ...(relayConfig ? { relayConfig } : {}) },
    roomIdFor(code),
    handlers.onJoinError ? { onJoinError: handlers.onJoinError } : undefined,
  ) as any

  // assignable handler properties (assigning replaces; active peers are replayed)
  room.onPeerJoin = (peerId: string) => handlers.onPeerJoin?.(peerId)
  room.onPeerLeave = (peerId: string) => handlers.onPeerLeave?.(peerId)

  const hello = room.makeAction('hello') as unknown as Action<HelloMsg>
  const roster = room.makeAction('roster') as unknown as Action<RosterMsg>
  const titles = room.makeAction('titles') as unknown as Action<ListMsg>
  const poster = room.makeAction('poster') as unknown as Action<Uint8Array>
  const swipe = room.makeAction('swipe') as unknown as Action<Swipe>
  const phase = room.makeAction('phase') as unknown as Action<PhaseMsg>
  const progress = room.makeAction('progress') as unknown as Action<ProgressMsg>
  const keep = room.makeAction('keep') as unknown as Action<KeepMsg>
  const vote = room.makeAction('vote') as unknown as Action<VoteMsg>
  const bye = room.makeAction('bye') as unknown as Action<ByeMsg>
  const resync = room.makeAction('resync', {
    kind: 'request',
    onRequest: (req: ResyncReq, ctx: { peerId: string }) =>
      handlers.onResyncRequest
        ? handlers.onResyncRequest(req, ctx.peerId)
        : ({ ok: false, reason: 'unknown' } satisfies ResyncRes),
  }) as any

  hello.onMessage = (m, c) => handlers.onHello?.(m, c.peerId)
  roster.onMessage = (m, c) => handlers.onRoster?.(m, c.peerId)
  titles.onMessage = (m, c) => handlers.onList?.(m, c.peerId)
  poster.onMessage = (bytes, c) =>
    handlers.onPoster?.(bytes as unknown as ArrayBuffer, String(c.metadata?.id ?? ''), c.peerId)
  swipe.onMessage = (m, c) => handlers.onSwipe?.(m, c.peerId)
  phase.onMessage = (m, c) => handlers.onPhase?.(m, c.peerId)
  progress.onMessage = (m, c) => handlers.onProgress?.(m, c.peerId)
  keep.onMessage = (m, c) => handlers.onKeep?.(m, c.peerId)
  vote.onMessage = (m, c) => handlers.onVote?.(m, c.peerId)
  bye.onMessage = (m, c) => handlers.onBye?.(m, c.peerId)

  const opts = (target?: string) => (target ? { target } : undefined)

  return {
    code,
    selfId,
    sendHello: (m, t) => void hello.send(m, opts(t)),
    sendRoster: (m, t) => void roster.send(m, opts(t)),
    sendList: (m, t) => titles.send(m, opts(t)),
    sendPoster: (itemId, bytes, t) =>
      poster.send(bytes, { ...(t ? { target: t } : {}), metadata: { id: itemId } }),
    sendSwipe: (m, t) => void swipe.send(m, opts(t)),
    sendPhase: (m, t) => void phase.send(m, opts(t)),
    sendProgress: (m, t) => void progress.send(m, opts(t)),
    sendKeep: (m, t) => void keep.send(m, opts(t)),
    sendVote: (m, t) => void vote.send(m, opts(t)),
    sendBye: (m) => void bye.send(m),
    requestResync: (req, target, timeoutMs = 8000) => resync.request(req, { target, timeoutMs }),
    peers: () => Object.keys(room.getPeers?.() ?? {}),
    leave: () => room.leave(),
  }
}
