import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  makeRoomCode,
  isValidCode,
  roomIdFor,
  buildList,
  decisionsOf,
  computeMatches,
  keepQuota,
  roundMode,
  computeSurvivors,
  computeFaceoffWinner,
  randomAnimalName,
  avatarGradient,
  initialOf,
  formatRuntime,
} from '../../src/lib/game'
import type { MediaItem, Swipe } from '../../src/lib/types'

const item = (id: string): MediaItem => ({
  id,
  title: `Title ${id}`,
  year: '2020',
  runtimeMins: 100,
  rating: 7,
  official: 'PG',
  genres: ['Drama'],
  overview: '',
  kind: 'Movie',
})

const titles = (...ids: string[]) => ids.map(item)
const log = (...pairs: [string, boolean][]): Swipe[] =>
  pairs.map(([itemId, yes], index) => ({ itemId, yes, index }))

afterEach(() => vi.restoreAllMocks())

describe('room codes', () => {
  it('generates 4 chars from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const code = makeRoomCode()
      expect(code).toHaveLength(4)
      // no 0/O/1/I anywhere
      expect(code).not.toMatch(/[0O1I]/)
      expect(isValidCode(code)).toBe(true)
    }
  })

  it('rejects malformed and ambiguous codes', () => {
    for (const bad of ['', 'AB', 'ABCDE', 'ab23', 'AB2O', 'AB2I', 'AB-2', 'AB 2']) {
      expect(isValidCode(bad), bad).toBe(false)
    }
  })

  it('namespaces the room id and upper-cases the code', () => {
    expect(roomIdFor('ab23')).toBe('flickflix-AB23')
    expect(roomIdFor('AB23')).toBe('flickflix-AB23')
  })
})

describe('buildList', () => {
  const twenty = titles(...Array.from({ length: 20 }, (_, i) => `m${i}`))

  it('keeps everything for "all"', () => {
    expect(buildList(twenty, 'all')).toHaveLength(20)
  })

  it('takes the newest N, in order', () => {
    const ten = buildList(twenty, '10')
    expect(ten).toHaveLength(10)
    expect(ten[0].id).toBe('m0')
    expect(ten[9].id).toBe('m9')
  })

  it('is a no-op when the library is smaller than the size', () => {
    expect(buildList(titles('a', 'b'), '50')).toHaveLength(2)
  })
})

describe('decisionsOf', () => {
  it('keeps the latest decision per item', () => {
    const d = decisionsOf(log(['a', true], ['b', false], ['a', false]))
    expect(d.get('a')).toBe(false)
    expect(d.get('b')).toBe(false)
    expect(d.size).toBe(2)
  })
})

describe('computeMatches', () => {
  const pool = titles('a', 'b', 'c')

  it('needs a yes from every player', () => {
    const matches = computeMatches(pool, [
      log(['a', true], ['b', true], ['c', false]),
      log(['a', true], ['b', false], ['c', true]),
    ])
    expect(matches).toEqual(['a'])
  })

  it('treats an unanswered title as not a match', () => {
    expect(computeMatches(pool, [log(['a', true]), log(['a', true], ['b', true])])).toEqual(['a'])
    expect(computeMatches(pool, [log(['b', true]), log(['a', true])])).toEqual([])
  })

  it('returns titles in list order, not swipe order', () => {
    const both = log(['c', true], ['b', true], ['a', true])
    expect(computeMatches(pool, [both, both])).toEqual(['a', 'b', 'c'])
  })

  it('is empty with no logs at all', () => {
    expect(computeMatches(pool, [])).toEqual([])
  })
})

describe('keepQuota / roundMode', () => {
  it('is half, rounded down, never below one', () => {
    expect(keepQuota(1)).toBe(1)
    expect(keepQuota(2)).toBe(1)
    expect(keepQuota(3)).toBe(1)
    expect(keepQuota(4)).toBe(2)
    expect(keepQuota(11)).toBe(5)
    expect(keepQuota(0)).toBe(1)
  })

  it('switches to the tap grid at ten or fewer', () => {
    expect(roundMode(11)).toBe('swipe')
    expect(roundMode(10)).toBe('grid')
    expect(roundMode(2)).toBe('grid')
  })
})

describe('computeSurvivors', () => {
  const pool = ['a', 'b', 'c', 'd']

  it('keeps only what everyone kept', () => {
    expect(computeSurvivors(pool, [['a', 'b'], ['b', 'c']])).toEqual(['b'])
  })

  it('preserves pool order', () => {
    expect(computeSurvivors(pool, [['c', 'a'], ['a', 'c']])).toEqual(['a', 'c'])
  })

  it('falls back to best-supported titles when nothing is unanimous', () => {
    // disjoint keeps: nothing survives on intersection, so the round would
    // wipe the pool — the fallback keeps quota-many of the supported titles
    const out = computeSurvivors(pool, [['a', 'b'], ['c']])
    expect(out).toHaveLength(2) // quota for a pool of 4
    expect(out).not.toContain('d') // nobody kept d
  })

  it('ranks the fallback by how many players kept each title', () => {
    const wide = ['a', 'b', 'c', 'd', 'e', 'f']
    // nothing unanimous across three players; a and c have two keeps each,
    // b/e/f one apiece, d none
    const out = computeSurvivors(wide, [['a', 'c'], ['a', 'c', 'e'], ['b', 'f']])
    expect(out).toHaveLength(3) // keepQuota(6)
    expect(out.slice(0, 2)).toEqual(['a', 'c']) // best-supported first
    expect(out).not.toContain('d') // nobody kept d
  })

  it('never wipes the pool when nobody kept anything', () => {
    expect(computeSurvivors(pool, [[], []])).toEqual(['a', 'b'])
  })

  it('returns the pool untouched when no keeps were submitted', () => {
    expect(computeSurvivors(pool, [])).toEqual(pool)
  })
})

describe('computeFaceoffWinner', () => {
  it('majority wins, and says it was not a tie', () => {
    expect(computeFaceoffWinner(['a', 'b'], ['a', 'a', 'b'])).toEqual({ winner: 'a', tie: false })
    expect(computeFaceoffWinner(['a', 'b'], ['b'])).toEqual({ winner: 'b', tie: false })
  })

  it('ignores votes for titles that are not finalists', () => {
    expect(computeFaceoffWinner(['a', 'b'], ['z', 'z', 'b'])).toEqual({ winner: 'b', tie: false })
  })

  it('flags a tie and breaks it randomly, always with a finalist', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    expect(computeFaceoffWinner(['a', 'b'], ['a', 'b'])).toEqual({ winner: 'a', tie: true })
    vi.spyOn(Math, 'random').mockReturnValue(0.9)
    expect(computeFaceoffWinner(['a', 'b'], ['a', 'b'])).toEqual({ winner: 'b', tie: true })
  })

  it('treats a no-vote face-off as a tie too', () => {
    const out = computeFaceoffWinner(['a', 'b'], [])
    expect(out.tie).toBe(true)
    expect(['a', 'b']).toContain(out.winner)
  })

  it('an even split of many votes is still a tie', () => {
    expect(computeFaceoffWinner(['a', 'b'], ['a', 'b', 'a', 'b']).tie).toBe(true)
    expect(computeFaceoffWinner(['a', 'b'], ['a', 'b', 'a']).tie).toBe(false)
  })
})

describe('names and formatting', () => {
  it('falls back to an animal name from a fixed pool', () => {
    const seen = new Set(Array.from({ length: 300 }, () => randomAnimalName()))
    expect(seen.size).toBeGreaterThan(1)
    for (const n of seen) expect(n).toMatch(/^[A-Z][a-z]+$/)
  })

  it('derives a stable gradient per name', () => {
    expect(avatarGradient('Jake')).toBe(avatarGradient('Jake'))
    expect(avatarGradient('Jake')).not.toBe(avatarGradient('Sam'))
    expect(avatarGradient('Jake')).toMatch(/^linear-gradient\(135deg, hsl\(\d+ 72% 55%\)/)
  })

  it('takes an upper-case initial, with a fallback', () => {
    expect(initialOf('  otter')).toBe('O')
    expect(initialOf('')).toBe('?')
    expect(initialOf('   ')).toBe('?')
  })

  it('formats runtimes as h/m', () => {
    expect(formatRuntime(null)).toBe('')
    expect(formatRuntime(0)).toBe('')
    expect(formatRuntime(45)).toBe('45m')
    expect(formatRuntime(60)).toBe('1h 00m')
    expect(formatRuntime(142)).toBe('2h 22m')
  })
})
