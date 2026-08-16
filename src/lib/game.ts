// Titles building, swipe logs and host-side match/round computation.
// Pure functions only — the host calls these and broadcasts results (A2).

import type { MediaItem, Swipe, ListSize } from './types'

// 4-char code from an unambiguous alphabet (no 0/O/1/I)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function makeRoomCode(): string {
  const buf = new Uint32Array(4)
  crypto.getRandomValues(buf)
  return [...buf].map((n) => CODE_ALPHABET[n % CODE_ALPHABET.length]).join('')
}

export function isValidCode(code: string): boolean {
  return /^[A-Z2-9]{4}$/.test(code) && [...code].every((c) => CODE_ALPHABET.includes(c))
}

export function roomIdFor(code: string): string {
  return `flickflix-${code.toUpperCase()}`
}

export function buildList(items: MediaItem[], size: ListSize): MediaItem[] {
  if (size === 'all') return items
  return items.slice(0, Number(size))
}

/** Latest decision per item from an indexed swipe log. */
export function decisionsOf(log: Swipe[]): Map<string, boolean> {
  const m = new Map<string, boolean>()
  for (const s of log) m.set(s.itemId, s.yes)
  return m
}

/** Items every player said yes to, in titles order. A match needs a yes from everyone. */
export function computeMatches(titles: MediaItem[], logs: Swipe[][]): string[] {
  if (logs.length === 0) return []
  const decided = logs.map(decisionsOf)
  return titles.filter((it) => decided.every((d) => d.get(it.id) === true)).map((it) => it.id)
}

/** Per-round keep quota: each player may keep at most half (rounded down, min 1). */
export function keepQuota(poolSize: number): number {
  return Math.max(1, Math.floor(poolSize / 2))
}

/** Pool > 10 → re-swipe with a quota counter; ≤ 10 → tap-to-keep grid. */
export function roundMode(poolSize: number): 'swipe' | 'grid' {
  return poolSize > 10 ? 'swipe' : 'grid'
}

/**
 * Survivors of an elimination round: only titles every player kept.
 * If the intersection is empty the round would kill the whole pool, so we fall
 * back to the titles kept by the most players (best-supported first, capped at
 * the quota) — the session must always move forward.
 */
export function computeSurvivors(pool: string[], keeps: string[][]): string[] {
  if (keeps.length === 0) return pool
  const kept = keeps.map((k) => new Set(k))
  const unanimous = pool.filter((id) => kept.every((s) => s.has(id)))
  if (unanimous.length > 0) return unanimous
  const scored = pool
    .map((id) => ({ id, n: kept.filter((s) => s.has(id)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
  if (scored.length === 0) return pool.slice(0, 2) // nobody kept anything — force a face-off
  return scored.slice(0, Math.max(2, keepQuota(pool.length))).map((x) => x.id)
}

/**
 * Face-off: majority wins; tie → coin flip. The host computes this ONCE and
 * broadcasts the result, so every player sees the identical outcome — clients
 * never roll their own randomness. `tie` tells the UI to show the
 * "Flipping a coin…" interstitial before the reveal.
 */
export function computeFaceoffWinner(
  finalists: string[],
  votes: string[],
): { winner: string; tie: boolean } {
  const tally = new Map<string, number>()
  for (const v of votes) tally.set(v, (tally.get(v) ?? 0) + 1)
  const [a, b] = finalists
  const na = tally.get(a) ?? 0
  const nb = tally.get(b) ?? 0
  if (na > nb) return { winner: a, tie: false }
  if (nb > na) return { winner: b, tie: false }
  return { winner: Math.random() < 0.5 ? a : b, tie: true }
}

const ANIMALS = [
  'Otter', 'Lynx', 'Heron', 'Badger', 'Marmot', 'Puffin', 'Gecko', 'Wombat',
  'Ibis', 'Stoat', 'Osprey', 'Quokka', 'Civet', 'Tapir', 'Fennec', 'Magpie',
]

export function randomAnimalName(): string {
  return ANIMALS[Math.floor(Math.random() * ANIMALS.length)]
}

/** Colored initial avatar: stable hue derived from the name. */
export function avatarGradient(name: string): string {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const hue = h % 360
  return `linear-gradient(135deg, hsl(${hue} 72% 55%), hsl(${(hue + 42) % 360} 72% 45%))`
}

export function initialOf(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase()
}

export function formatRuntime(mins: number | null): string {
  if (!mins) return ''
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}
