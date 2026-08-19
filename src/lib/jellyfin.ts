// Jellyfin API client — endpoints verified against Jellyfin 10.11 (docs/TECH.md).
// Only the host ever calls this module; credentials never leave the host device.

import type { MediaItem, MediaKind, SavedLibrary } from './types'

const CLIENT = 'Tindarr'
const VERSION = '1.0.0'

export function normalizeServerUrl(url: string): string {
  let u = url.trim()
  if (!u) return u
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u
  return u.replace(/\/+$/, '')
}

/** Mixed content: an http:// server can never be reached from an https:// page. */
export function isMixedContentBlocked(serverUrl: string): boolean {
  return location.protocol === 'https:' && /^http:\/\//i.test(serverUrl.trim())
}

function deviceId(): string {
  const k = 'flickflix:deviceId'
  let id = localStorage.getItem(k)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(k, id)
  }
  return id
}

export async function authenticate(
  serverUrl: string,
  username: string,
  password: string,
): Promise<SavedLibrary> {
  const base = normalizeServerUrl(serverUrl)
  const dev = deviceId()
  const res = await fetch(`${base}/Users/AuthenticateByName`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Emby-Authorization': `MediaBrowser Client="${CLIENT}", Device="Browser", DeviceId="${dev}", Version="${VERSION}"`,
    },
    body: JSON.stringify({ Username: username, Pw: password }),
  })
  if (res.status === 401 || res.status === 403) {
    throw new Error('That sign-in was rejected — check the username and password.')
  }
  if (!res.ok) {
    throw new Error(`The server answered with ${res.status} — is that a Jellyfin URL?`)
  }
  const data = await res.json()
  return {
    serverUrl: base,
    username,
    token: data.AccessToken as string,
    userId: data.User.Id as string,
    deviceId: dev,
    authMode: 'password',
  }
}

/** A Jellyfin account the API key can read on behalf of. */
export interface JellyfinUser {
  id: string
  name: string
}

/**
 * Everyone on the server, for the choose-a-user step of API-key sign-in.
 * An API key belongs to the server rather than a person, so the watched list
 * it should read has to be picked before anything can be fetched.
 */
export async function listUsers(serverUrl: string, apiKey: string): Promise<JellyfinUser[]> {
  const base = normalizeServerUrl(serverUrl)
  const res = await fetch(`${base}/Users`, {
    headers: { Authorization: `MediaBrowser Token="${apiKey.trim()}"` },
  })
  if (res.status === 401 || res.status === 403) {
    throw new Error('That API key was rejected — check it was copied in full.')
  }
  if (!res.ok) {
    throw new Error(`The server answered with ${res.status} — is that a Jellyfin URL?`)
  }
  const data = (await res.json()) as { Id?: string; Name?: string }[]
  const users = (Array.isArray(data) ? data : [])
    .filter((u) => u?.Id)
    .map((u) => ({ id: u.Id as string, name: u.Name ?? '' }))
  if (users.length === 0) throw new Error('That key works, but the server has no users on it.')
  return users
}

/** The picked user plus the key that found them — the key itself is the token. */
export function libraryFromApiKey(
  serverUrl: string,
  apiKey: string,
  user: JellyfinUser,
): SavedLibrary {
  return {
    serverUrl: normalizeServerUrl(serverUrl),
    username: user.name,
    token: apiKey.trim(),
    userId: user.id,
    deviceId: deviceId(),
    authMode: 'apikey',
  }
}

function authHeaders(lib: SavedLibrary): HeadersInit {
  return { Authorization: `MediaBrowser Token="${lib.token}"` }
}

interface JellyfinItem {
  Id: string
  Name: string
  RecursiveItemCount?: number
  UserData?: { UnplayedItemCount?: number }
  ProductionYear?: number
  PremiereDate?: string
  RunTimeTicks?: number
  CommunityRating?: number
  OfficialRating?: string
  Genres?: string[]
  Overview?: string
  DateCreated?: string
  SeriesName?: string
  ParentIndexNumber?: number
  IndexNumber?: number
}

function toMediaItem(it: JellyfinItem, kind: MediaKind): MediaItem {
  const year = it.ProductionYear
    ? String(it.ProductionYear)
    : it.PremiereDate
      ? it.PremiereDate.slice(0, 4)
      : ''
  return {
    id: it.Id,
    title: it.Name,
    year,
    runtimeMins: it.RunTimeTicks ? Math.round(it.RunTimeTicks / 600_000_000) : null,
    rating: it.CommunityRating ?? null,
    official: it.OfficialRating ?? null,
    genres: it.Genres ?? [],
    overview: it.Overview ?? '',
    kind: kind === 'Movies' ? 'Movie' : 'Series',
    seriesName: it.SeriesName,
    seasonEpisode:
      it.ParentIndexNumber != null && it.IndexNumber != null
        ? `S${it.ParentIndexNumber} E${it.IndexNumber}`
        : undefined,
  }
}

/** Unwatched movies, newest first (server-sorted). */
export async function fetchUnwatchedMovies(lib: SavedLibrary): Promise<MediaItem[]> {
  const q = new URLSearchParams({
    userId: lib.userId,
    IncludeItemTypes: 'Movie',
    Recursive: 'true',
    Filters: 'IsUnplayed',
    SortBy: 'DateCreated',
    SortOrder: 'Descending',
    Fields: 'Overview,Genres,RunTimeTicks,DateCreated,PremiereDate,CommunityRating,OfficialRating',
  })
  const res = await fetch(`${lib.serverUrl}/Items?${q}`, { headers: authHeaders(lib) })
  if (!res.ok) throw new Error(`Could not load your library (${res.status}).`)
  const data = await res.json()
  return ((data.Items ?? []) as JellyfinItem[]).map((it) => toMediaItem(it, 'Movies'))
}

/** TV next-up: one unwatched episode per show; NOT server-sorted — sort client-side by DateCreated. */
export async function fetchNextUp(lib: SavedLibrary): Promise<MediaItem[]> {
  const q = new URLSearchParams({
    userId: lib.userId,
    Fields: 'Overview,DateCreated',
    // explicit Limit: some Jellyfin setups cap NextUp pages by default
    Limit: '2000',
  })
  const res = await fetch(`${lib.serverUrl}/Shows/NextUp?${q}`, { headers: authHeaders(lib) })
  if (!res.ok) throw new Error(`Could not load your library (${res.status}).`)
  const data = await res.json()
  const items = ((data.Items ?? []) as JellyfinItem[]).sort((a, b) =>
    (b.DateCreated ?? '').localeCompare(a.DateCreated ?? ''),
  )
  return items.map((it) => toMediaItem(it, 'TV'))
}

/**
 * How much is available to choose from, for the pick-a-type step: unwatched
 * movies, and shows with at least one unwatched episode. Uses Limit=1 and the
 * server's TotalRecordCount so this stays cheap on a big library.
 */
export async function countAvailable(lib: SavedLibrary): Promise<{ movies: number; tv: number }> {
  const movieQuery = new URLSearchParams({
    userId: lib.userId,
    IncludeItemTypes: 'Movie',
    Recursive: 'true',
    Filters: 'IsUnplayed',
    Limit: '1',
  })
  // Counts come from the server's TotalRecordCount (Limit=1 pages), never a
  // page length. TV counts shows with ANY unwatched episode — that covers both
  // "continue watching" and "new" modes, unlike NextUp, which only returns
  // started shows and undercounts the tile badly.
  const tvQuery = new URLSearchParams({
    userId: lib.userId,
    IncludeItemTypes: 'Series',
    Recursive: 'true',
    Filters: 'IsUnplayed',
    Limit: '1',
  })

  const total = async (url: string): Promise<number> => {
    try {
      const res = await fetch(url, { headers: authHeaders(lib) })
      if (!res.ok) return 0
      const data = await res.json()
      return Number(data.TotalRecordCount ?? (data.Items ?? []).length) || 0
    } catch {
      return 0
    }
  }

  const [movies, tv] = await Promise.all([
    total(`${lib.serverUrl}/Items?${movieQuery}`),
    total(`${lib.serverUrl}/Items?${tvQuery}`),
  ])
  return { movies, tv }
}

/**
 * "New" TV: shows nobody has started. `Filters=IsUnplayed` on Series means
 * "has at least one unplayed episode" (started shows qualify too), so the
 * unstarted set is narrowed client-side to series whose unplayed count equals
 * their total episode count — i.e. no episode has ever been marked played.
 * (Verified against a live Jellyfin server; shows with only resume-position
 * progress have no played episodes and still count as new.)
 * The item represents the SHOW: series id, poster and overview.
 */
export async function fetchNewShows(lib: SavedLibrary): Promise<MediaItem[]> {
  const q = new URLSearchParams({
    userId: lib.userId,
    IncludeItemTypes: 'Series',
    Recursive: 'true',
    Filters: 'IsUnplayed',
    SortBy: 'DateCreated',
    SortOrder: 'Descending',
    Fields:
      'Overview,Genres,RunTimeTicks,DateCreated,PremiereDate,CommunityRating,OfficialRating,RecursiveItemCount',
  })
  const res = await fetch(`${lib.serverUrl}/Items?${q}`, { headers: authHeaders(lib) })
  if (!res.ok) throw new Error(`Could not load your library (${res.status}).`)
  const data = await res.json()
  return ((data.Items ?? []) as JellyfinItem[])
    .filter(
      (it) =>
        it.RecursiveItemCount != null &&
        it.UserData?.UnplayedItemCount === it.RecursiveItemCount,
    )
    .map((it) => toMediaItem(it, 'TV'))
}

/**
 * Tag "new show" items with their concrete first available episode (SxEy) —
 * one Limit=1 episodes lookup per show, so call this AFTER the list is cut to
 * size. Libraries often start mid-run, so this is the real first episode on
 * the server, not an assumed S1 E1.
 */
export async function annotateFirstEpisodes(lib: SavedLibrary, items: MediaItem[]): Promise<void> {
  await Promise.all(
    items.map(async (item) => {
      try {
        const q = new URLSearchParams({ userId: lib.userId, Limit: '1' })
        const res = await fetch(`${lib.serverUrl}/Shows/${item.id}/Episodes?${q}`, {
          headers: authHeaders(lib),
        })
        if (!res.ok) return
        const data = await res.json()
        const ep = ((data.Items ?? []) as JellyfinItem[])[0]
        if (ep?.ParentIndexNumber != null && ep.IndexNumber != null) {
          item.seasonEpisode = `S${ep.ParentIndexNumber} E${ep.IndexNumber}`
        }
      } catch {
        // tag is decorative — a failed lookup just leaves the show untagged
      }
    }),
  )
}

/** ~400px primary poster as a blob — host streams these to guests over the data channel. */
export async function fetchPosterBlob(lib: SavedLibrary, itemId: string): Promise<Blob | null> {
  try {
    const res = await fetch(`${lib.serverUrl}/Items/${itemId}/Images/Primary?maxWidth=400`)
    if (!res.ok) return null
    return await res.blob()
  } catch {
    return null
  }
}
