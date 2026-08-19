import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  normalizeServerUrl,
  isMixedContentBlocked,
  authenticate,
  listUsers,
  libraryFromApiKey,
  fetchUnwatchedMovies,
  fetchNextUp,
  countAvailable,
  fetchPosterBlob,
} from '../../src/lib/jellyfin'
import type { SavedLibrary } from '../../src/lib/types'

const lib: SavedLibrary = {
  serverUrl: 'https://jelly.example',
  username: 'tester',
  token: 'tok',
  userId: 'uid-1',
  deviceId: 'dev-1',
}

/** Capture calls and answer each with a canned response. */
function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      return handler(url, init)
    }),
  )
  return calls
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('normalizeServerUrl', () => {
  it('adds https when no scheme is given, and trims trailing slashes', () => {
    expect(normalizeServerUrl(' jelly.example:8096/ ')).toBe('https://jelly.example:8096')
    expect(normalizeServerUrl('http://box.lan//')).toBe('http://box.lan')
    expect(normalizeServerUrl('HTTPS://Box.lan')).toBe('HTTPS://Box.lan')
    expect(normalizeServerUrl('')).toBe('')
  })
})

describe('isMixedContentBlocked', () => {
  it('is false on an http page (jsdom default origin)', () => {
    expect(location.protocol).toBe('http:')
    expect(isMixedContentBlocked('http://box.lan:8096')).toBe(false)
  })

  // the https-page half of this lives in mixed-content.test.ts, which runs in
  // a jsdom instance served from an https origin (location can't be patched)
})

describe('authenticate', () => {
  it('posts credentials with the Tindarr auth header and returns the library', async () => {
    const calls = mockFetch(() => json({ AccessToken: 'tok', User: { Id: 'uid-1' } }))
    const got = await authenticate(' jelly.example ', 'tester', 'hunter2')

    expect(calls[0].url).toBe('https://jelly.example/Users/AuthenticateByName')
    expect(calls[0].init?.method).toBe('POST')
    const headers = calls[0].init?.headers as Record<string, string>
    expect(headers['X-Emby-Authorization']).toMatch(/Client="Tindarr"/)
    expect(headers['X-Emby-Authorization']).toMatch(/DeviceId="[^"]+"/)
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ Username: 'tester', Pw: 'hunter2' })
    expect(got).toMatchObject({ serverUrl: 'https://jelly.example', username: 'tester', token: 'tok', userId: 'uid-1' })
  })

  it('reuses one device id across sign-ins', async () => {
    mockFetch(() => json({ AccessToken: 't', User: { Id: 'u' } }))
    const a = await authenticate('jelly.example', 'a', 'p')
    const b = await authenticate('jelly.example', 'a', 'p')
    expect(a.deviceId).toBe(b.deviceId)
    expect(localStorage.getItem('flickflix:deviceId')).toBe(a.deviceId)
  })

  it('explains a rejected sign-in, and any other status separately', async () => {
    mockFetch(() => json({}, 401))
    await expect(authenticate('jelly.example', 'a', 'bad')).rejects.toThrow(/sign-in was rejected/)
    mockFetch(() => json({}, 403))
    await expect(authenticate('jelly.example', 'a', 'bad')).rejects.toThrow(/sign-in was rejected/)
    mockFetch(() => json({}, 502))
    await expect(authenticate('jelly.example', 'a', 'p')).rejects.toThrow(/answered with 502/)
  })
})

describe('API-key sign-in', () => {
  it('lists the server\'s users with the key as the token', async () => {
    const calls = mockFetch(() => json([{ Id: 'uid-9', Name: 'Tester' }, { Id: 'uid-2', Name: 'Other' }]))
    const users = await listUsers(' jelly.example ', ' key-abc ')

    expect(calls[0].url).toBe('https://jelly.example/Users')
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(
      'MediaBrowser Token="key-abc"',
    )
    expect(users).toEqual([
      { id: 'uid-9', name: 'Tester' },
      { id: 'uid-2', name: 'Other' },
    ])
  })

  it('reports a rejected key, any other status, and a server with nobody on it', async () => {
    mockFetch(() => json({}, 401))
    await expect(listUsers('jelly.example', 'bad')).rejects.toThrow(/API key was rejected/)
    mockFetch(() => json({}, 403))
    await expect(listUsers('jelly.example', 'bad')).rejects.toThrow(/API key was rejected/)
    mockFetch(() => json({}, 502))
    await expect(listUsers('jelly.example', 'key')).rejects.toThrow(/answered with 502/)
    mockFetch(() => json([]))
    await expect(listUsers('jelly.example', 'key')).rejects.toThrow(/no users on it/)
  })

  it('builds the library from the picked user, keeping the key as the token', () => {
    const got = libraryFromApiKey(' jelly.example/ ', ' key-abc ', { id: 'uid-9', name: 'Tester' })
    expect(got).toMatchObject({
      serverUrl: 'https://jelly.example',
      username: 'Tester',
      token: 'key-abc',
      userId: 'uid-9',
      authMode: 'apikey',
    })
    expect(got.deviceId).toBeTruthy()
  })
})

describe('fetchUnwatchedMovies', () => {
  it('asks for unwatched movies newest-first and maps the fields', async () => {
    const calls = mockFetch(() =>
      json({
        Items: [
          {
            Id: 'm1',
            Name: 'Test Movie',
            ProductionYear: 2021,
            RunTimeTicks: 90 * 600_000_000,
            CommunityRating: 7.4,
            OfficialRating: 'PG-13',
            Genres: ['Drama'],
            Overview: 'ov',
          },
          { Id: 'm2', Name: 'No Metadata', PremiereDate: '1999-04-02T00:00:00Z' },
        ],
      }),
    )
    const items = await fetchUnwatchedMovies(lib)

    const q = new URL(calls[0].url).searchParams
    expect(new URL(calls[0].url).pathname).toBe('/Items')
    expect(q.get('userId')).toBe('uid-1')
    expect(q.get('IncludeItemTypes')).toBe('Movie')
    expect(q.get('Recursive')).toBe('true')
    expect(q.get('Filters')).toBe('IsUnplayed')
    expect(q.get('SortBy')).toBe('DateCreated')
    expect(q.get('SortOrder')).toBe('Descending')
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(
      'MediaBrowser Token="tok"',
    )

    // RunTimeTicks → minutes; missing metadata degrades instead of throwing
    expect(items[0]).toMatchObject({ id: 'm1', title: 'Test Movie', year: '2021', runtimeMins: 90, kind: 'Movie' })
    expect(items[1]).toMatchObject({ id: 'm2', year: '1999', runtimeMins: null, rating: null, genres: [] })
  })

  it('rounds odd tick counts to the nearest minute', async () => {
    mockFetch(() => json({ Items: [{ Id: 'x', Name: 'X', RunTimeTicks: 5_429_000_000 }] }))
    const [it] = await fetchUnwatchedMovies(lib)
    expect(it.runtimeMins).toBe(9) // 9.05 minutes
  })

  it('throws with the status when the library call fails', async () => {
    mockFetch(() => json({}, 500))
    await expect(fetchUnwatchedMovies(lib)).rejects.toThrow(/Could not load your library \(500\)/)
  })

  it('tolerates a response with no Items array', async () => {
    mockFetch(() => json({}))
    expect(await fetchUnwatchedMovies(lib)).toEqual([])
  })
})

describe('fetchNextUp', () => {
  it('sorts client-side by DateCreated, newest first, and labels the episode', async () => {
    mockFetch(() =>
      json({
        Items: [
          { Id: 'e1', Name: 'Old', DateCreated: '2026-01-01T00:00:00Z', SeriesName: 'Show A', ParentIndexNumber: 1, IndexNumber: 2 },
          { Id: 'e2', Name: 'New', DateCreated: '2026-03-01T00:00:00Z', SeriesName: 'Show B', ParentIndexNumber: 3, IndexNumber: 4 },
          { Id: 'e3', Name: 'Mid', DateCreated: '2026-02-01T00:00:00Z' },
        ],
      }),
    )
    const items = await fetchNextUp(lib)
    expect(items.map((i) => i.id)).toEqual(['e2', 'e3', 'e1'])
    expect(items[0]).toMatchObject({ kind: 'Series', seriesName: 'Show B', seasonEpisode: 'S3 E4' })
    expect(items[1].seasonEpisode).toBeUndefined() // no numbering → no label
  })

  it('throws with the status when NextUp fails', async () => {
    mockFetch(() => json({}, 404))
    await expect(fetchNextUp(lib)).rejects.toThrow(/Could not load your library \(404\)/)
  })
})

describe('countAvailable', () => {
  it('counts movies and series separately, with Limit=1 and TotalRecordCount', async () => {
    // TV counts series with any unwatched episode, so both halves are /Items
    // queries told apart by the type filter — NextUp would undercount, since
    // it only knows about shows somebody has already started.
    const calls = mockFetch((url) =>
      new URL(url).searchParams.get('IncludeItemTypes') === 'Series'
        ? json({ TotalRecordCount: 12, Items: [] })
        : json({ TotalRecordCount: 340, Items: [] }),
    )
    expect(await countAvailable(lib)).toEqual({ movies: 340, tv: 12 })
    expect(calls).toHaveLength(2)
    for (const c of calls) {
      const q = new URL(c.url).searchParams
      expect(q.get('Limit')).toBe('1')
      expect(q.get('Filters')).toBe('IsUnplayed')
    }
  })

  it('falls back to the item count, and reports zero on failure', async () => {
    mockFetch((url) =>
      new URL(url).searchParams.get('IncludeItemTypes') === 'Series'
        ? json({}, 500)
        : json({ Items: [{ Id: 'a' }] }),
    )
    expect(await countAvailable(lib)).toEqual({ movies: 1, tv: 0 })

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await countAvailable(lib)).toEqual({ movies: 0, tv: 0 })
  })
})

describe('fetchPosterBlob', () => {
  it('requests a ~400px primary image', async () => {
    const calls = mockFetch(() => new Response('img', { status: 200 }))
    const blob = await fetchPosterBlob(lib, 'm1')
    expect(new URL(calls[0].url).pathname).toBe('/Items/m1/Images/Primary')
    expect(new URL(calls[0].url).searchParams.get('maxWidth')).toBe('400')
    expect(blob).not.toBeNull()
  })

  it('returns null rather than throwing when the poster is missing or the server is down', async () => {
    mockFetch(() => new Response('', { status: 404 }))
    expect(await fetchPosterBlob(lib, 'm1')).toBeNull()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await fetchPosterBlob(lib, 'm1')).toBeNull()
  })
})
