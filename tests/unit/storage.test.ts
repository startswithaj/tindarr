import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  SESSION_TTL_MS,
  loadLibrary,
  saveLibrary,
  clearLibrary,
  loadSession,
  saveSession,
  clearSession,
  loadName,
  saveName,
  introSeen,
  setIntroSeen,
} from '../../src/lib/storage'
import type { SavedLibrary, SessionSnapshot } from '../../src/lib/types'

const lib: SavedLibrary = {
  serverUrl: 'https://jelly.example',
  username: 'tester',
  token: 'tok',
  userId: 'uid',
  deviceId: 'dev',
}

const snapshot = (over: Partial<SessionSnapshot> = {}): SessionSnapshot => ({
  savedAt: Date.now(),
  code: 'AB23',
  role: 'guest',
  name: 'Otter',
  kind: 'Movies',
  titles: [
    {
      id: 'm1',
      title: 'Test Movie',
      year: '2020',
      runtimeMins: 100,
      rating: 7,
      official: 'PG',
      genres: [],
      overview: '',
      kind: 'Movie',
    },
  ],
  myLog: [{ itemId: 'm1', yes: true, index: 0 }],
  phase: { stage: 'swiping', roundN: 0, pool: [], matches: [], locked: false, seq: 1 },
  ...over,
})

beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

describe('saved library', () => {
  it('round-trips and clears', () => {
    expect(loadLibrary()).toBeNull()
    saveLibrary(lib)
    expect(loadLibrary()).toEqual(lib)
    clearLibrary()
    expect(loadLibrary()).toBeNull()
  })

  it('survives corrupt json without throwing', () => {
    localStorage.setItem('flickflix:library', '{not json')
    expect(loadLibrary()).toBeNull()
  })
})

describe('session snapshot', () => {
  it('round-trips and stamps savedAt', () => {
    saveSession(snapshot({ savedAt: 0 }))
    const got = loadSession()
    expect(got?.code).toBe('AB23')
    expect(got?.titles[0].title).toBe('Test Movie')
    expect(got!.savedAt).toBeGreaterThan(0)
  })

  it('expires 30 minutes after the last activity', () => {
    expect(SESSION_TTL_MS).toBe(30 * 60 * 1000)
    saveSession(snapshot())

    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + SESSION_TTL_MS - 1000)
    expect(loadSession()).not.toBeNull() // still inside the window

    vi.setSystemTime(Date.now() + SESSION_TTL_MS + 1000)
    expect(loadSession()).toBeNull()
    // an expired snapshot is dropped, not just hidden
    expect(localStorage.getItem('flickflix:session')).toBeNull()
  })

  it('every save refreshes the clock, so an active session never expires', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    saveSession(snapshot())
    for (let i = 0; i < 5; i++) {
      vi.setSystemTime(Date.now() + 20 * 60 * 1000) // 20 min of activity gaps
      expect(loadSession()).not.toBeNull()
      saveSession(snapshot())
    }
  })

  it('migrates a legacy snapshot that stored the list under "deck"', () => {
    const legacy = snapshot()
    const raw = { ...legacy, deck: legacy.titles, savedAt: Date.now() } as Record<string, unknown>
    delete raw.titles
    localStorage.setItem('flickflix:session', JSON.stringify(raw))
    expect(loadSession()?.titles[0].id).toBe('m1')
  })

  it('drops snapshots that are still unusable after migration', () => {
    for (const bad of [
      { savedAt: Date.now(), code: 'AB23', myLog: [], phase: {} }, // no titles
      { savedAt: Date.now(), code: 'AB23', titles: [], phase: {} }, // no log
      { savedAt: Date.now(), titles: [], myLog: [], phase: {} }, // no code
      { savedAt: Date.now(), code: 'AB23', titles: [], myLog: [] }, // no phase
    ]) {
      localStorage.setItem('flickflix:session', JSON.stringify(bad))
      expect(loadSession()).toBeNull()
      expect(localStorage.getItem('flickflix:session')).toBeNull()
    }
  })

  it('clears on demand', () => {
    saveSession(snapshot())
    clearSession()
    expect(loadSession()).toBeNull()
  })
})

describe('name and first-run flag', () => {
  it('round-trips the name, defaulting to empty', () => {
    expect(loadName()).toBe('')
    saveName('Otter')
    expect(loadName()).toBe('Otter')
  })

  it('remembers a dismissed explainer', () => {
    expect(introSeen()).toBe(false)
    setIntroSeen()
    expect(introSeen()).toBe(true)
  })
})
