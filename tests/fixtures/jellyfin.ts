// Mock Jellyfin: Playwright route interception serving fixture JSON + posters.
// Deterministic, offline, runs anywhere (docs/TESTING.md layer 2).

import type { Page } from '@playwright/test'

export const MOCK_SERVER = 'https://mock-jellyfin.test'
export const MOCK_USER = 'tester'
export const MOCK_PASSWORD = 'hunter2'
export const MOCK_API_KEY = 'mock-api-key'

export interface FixtureItem {
  Id: string
  Name: string
  ProductionYear: number
  RunTimeTicks: number
  CommunityRating: number
  OfficialRating: string
  Genres: string[]
  Overview: string
  DateCreated: string
  SeriesName?: string
  ParentIndexNumber?: number
  IndexNumber?: number
  /** Series only: total episodes, and how many are still unplayed. */
  RecursiveItemCount?: number
  UserData?: { UnplayedItemCount: number }
}

/**
 * n untouched series, newest first — the "New" TV path. fetchNewShows keeps
 * only shows where every episode is unplayed, so the counts have to match.
 */
export function newShowFixtures(n: number): FixtureItem[] {
  return Array.from({ length: n }, (_, i) => ({
    Id: `series-${String(i + 1).padStart(3, '0')}`,
    Name: `Test Show ${i + 1}`,
    ProductionYear: 2015 + (i % 10),
    RunTimeTicks: 45 * 600_000_000,
    CommunityRating: 6 + (i % 4),
    OfficialRating: 'TV-MA',
    Genres: ['Thriller'],
    Overview: `Fixture overview for show ${i + 1}.`,
    DateCreated: new Date(Date.UTC(2026, 0, 200 - i)).toISOString(),
    RecursiveItemCount: 8,
    UserData: { UnplayedItemCount: 8 },
  }))
}

/** n deterministic movies, newest first (the server sorts; we pre-sort the fixture). */
export function movieFixtures(n: number): FixtureItem[] {
  return Array.from({ length: n }, (_, i) => ({
    Id: `movie-${String(i + 1).padStart(3, '0')}`,
    Name: `Test Movie ${i + 1}`,
    ProductionYear: 1990 + (i % 30),
    RunTimeTicks: (90 + i) * 600_000_000,
    CommunityRating: 5 + (i % 5),
    OfficialRating: 'PG-13',
    Genres: ['Drama'],
    Overview: `Fixture overview for movie ${i + 1}.`,
    DateCreated: new Date(Date.UTC(2026, 0, 200 - i)).toISOString(),
  }))
}

/** NextUp episodes returned deliberately out of DateCreated order (client sorts). */
export function nextUpFixtures(n: number): FixtureItem[] {
  return Array.from({ length: n }, (_, i) => ({
    Id: `ep-${String(i + 1).padStart(3, '0')}`,
    Name: `Episode ${i + 1}`,
    ProductionYear: 2020,
    RunTimeTicks: 45 * 600_000_000,
    CommunityRating: 7,
    OfficialRating: 'TV-14',
    Genres: ['Comedy'],
    Overview: `Fixture episode ${i + 1}.`,
    DateCreated: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
    SeriesName: `Show ${i + 1}`,
    ParentIndexNumber: 1,
    IndexNumber: i + 1,
  }))
}

// 1x1 JPEG, small enough that poster streaming never dominates a test.
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a' +
    'HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAA' +
    'AAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
)

export interface MockOptions {
  items?: FixtureItem[]
  nextUp?: FixtureItem[]
  /** series for the TV "New" path (unstarted shows) */
  newShows?: FixtureItem[]
  /** 401 the login instead of accepting it */
  rejectLogin?: boolean
  /** who /Users reports, for the API-key path (default: the one mock user) */
  users?: { Id: string; Name: string }[]
  /** 401 the /Users lookup, as a bad API key would */
  rejectApiKey?: boolean
  /** serve posters (off by default: faster, and posters are not protocol-critical) */
  posters?: boolean
}

/** Intercept every call jellyfin.ts can make. Install before the first navigation. */
export async function mockJellyfin(page: Page, opts: MockOptions = {}): Promise<void> {
  const items = opts.items ?? movieFixtures(6)
  const nextUp = opts.nextUp ?? nextUpFixtures(4)
  const newShows = opts.newShows ?? newShowFixtures(5)

  await page.route(`${MOCK_SERVER}/**`, async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname

    if (path === '/Users/AuthenticateByName') {
      if (opts.rejectLogin) return route.fulfill({ status: 401, body: 'Unauthorized' })
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ AccessToken: 'mock-token', User: { Id: 'mock-user-id' } }),
      })
    }
    if (path === '/Users') {
      if (opts.rejectApiKey) return route.fulfill({ status: 401, body: 'Unauthorized' })
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(opts.users ?? [{ Id: 'mock-user-id', Name: MOCK_USER }]),
      })
    }
    if (path === '/Items') {
      // Movies and series come from the same endpoint, told apart by the type
      // filter: /Items?IncludeItemTypes=Series is the "New shows" query (and
      // the TV half of the availability counts).
      const isSeries = url.searchParams.get('IncludeItemTypes') === 'Series'
      const body = isSeries ? newShows : items
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ Items: body, TotalRecordCount: body.length }),
      })
    }
    // one Limit=1 episode lookup per "new" show, for the SxEy tag
    const epMatch = path.match(/^\/Shows\/([^/]+)\/Episodes$/)
    if (epMatch) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          Items: [{ Id: `${epMatch[1]}-ep1`, Name: 'Pilot', ParentIndexNumber: 1, IndexNumber: 1 }],
        }),
      })
    }
    if (path === '/Shows/NextUp') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ Items: nextUp }),
      })
    }
    if (/^\/Items\/[^/]+\/Images\/Primary$/.test(path)) {
      if (!opts.posters) return route.fulfill({ status: 404, body: '' })
      return route.fulfill({ status: 200, contentType: 'image/jpeg', body: TINY_JPEG })
    }
    return route.fulfill({ status: 404, body: '' })
  })
}
