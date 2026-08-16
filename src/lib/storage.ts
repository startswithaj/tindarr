// localStorage: saved library, session snapshot (30-minute inactivity expiry), player name.

import type { SavedLibrary, SessionSnapshot } from './types'

const K_LIB = 'flickflix:library'
const K_SESSION = 'flickflix:session'
const K_NAME = 'flickflix:name'
const K_INTRO = 'flickflix:introSeen'

// Measured from last activity: every persisted mutation rewrites the snapshot
// with a fresh `savedAt` (see saveSession), so only 30 idle minutes expire it.
export const SESSION_TTL_MS = 30 * 60 * 1000

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage full or blocked — resume just won't work; the live session is unaffected
  }
}

export function loadLibrary(): SavedLibrary | null {
  return read<SavedLibrary>(K_LIB)
}
export function saveLibrary(lib: SavedLibrary) {
  write(K_LIB, lib)
}
export function clearLibrary() {
  localStorage.removeItem(K_LIB)
}

export function loadSession(): SessionSnapshot | null {
  const raw = read<Record<string, unknown>>(K_SESSION)
  if (!raw) return null
  if (Date.now() - Number(raw.savedAt ?? 0) > SESSION_TTL_MS) {
    clearSession()
    return null
  }
  // Snapshots written by older versions stored the title list under a
  // different key. Carry those over rather than handing the UI a half-built
  // object, and drop anything still unusable — a stale snapshot is never worth
  // a crash on load.
  const snap = { ...raw } as unknown as SessionSnapshot
  const legacyTitles = (raw as { deck?: unknown }).deck
  if (!Array.isArray(snap.titles) && Array.isArray(legacyTitles)) {
    snap.titles = legacyTitles as SessionSnapshot['titles']
  }
  if (!Array.isArray(snap.titles) || !Array.isArray(snap.myLog) || !snap.phase || !snap.code) {
    clearSession()
    return null
  }
  return snap
}
export function saveSession(snap: SessionSnapshot) {
  write(K_SESSION, { ...snap, savedAt: Date.now() })
}
export function clearSession() {
  localStorage.removeItem(K_SESSION)
}

export function loadName(): string {
  try {
    return localStorage.getItem(K_NAME) ?? ''
  } catch {
    return ''
  }
}
export function saveName(name: string) {
  try {
    localStorage.setItem(K_NAME, name)
  } catch {
    // non-fatal
  }
}

/** First-run format explainer: has this device dismissed it for good? */
export function introSeen(): boolean {
  try {
    return localStorage.getItem(K_INTRO) === '1'
  } catch {
    return false
  }
}
export function setIntroSeen() {
  try {
    localStorage.setItem(K_INTRO, '1')
  } catch {
    // non-fatal — the explainer just shows again next time
  }
}
