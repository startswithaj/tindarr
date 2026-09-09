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

/**
 * A sign-in that never got an HTTP answer. `message` is the plain-language
 * explanation for the screen; `detail` is the browser's own wording (Safari's
 * "Load failed", Chrome's "Failed to fetch") plus what the probe found, for
 * the small diagnostic line underneath.
 */
export class ConnectError extends Error {
  detail: string
  constructor(message: string, detail: string) {
    super(message)
    this.name = 'ConnectError'
    this.detail = detail
  }
}

/**
 * Work out why a fetch to the server threw, rather than returning a status.
 * A `no-cors` probe of the public info endpoint resolves (opaquely) whenever
 * the browser can complete DNS + TCP + TLS to the host, even if the server
 * would refuse the actual request. So: probe succeeds → the server is there
 * and the real request was blocked in the browser (CORS / reverse proxy);
 * probe fails too → this device can't reach the host at all.
 */
async function explainConnectFailure(base: string, cause: unknown): Promise<ConnectError> {
  const host = base.replace(/^https?:\/\//, '')
  const raw = cause instanceof Error ? cause.message : String(cause)
  let reachable = false
  try {
    await fetch(`${base}/System/Info/Public`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(6000) })
    reachable = true
  } catch {
    reachable = false
  }
  if (reachable) {
    return new ConnectError(
      `${host} is reachable but blocked this browser's request — the server or its reverse proxy isn't allowing cross-origin (CORS) requests from this page.`,
      `Browser said "${raw}" · reachability probe OK · likely CORS / proxy`,
    )
  }
  return new ConnectError(
    `Couldn't reach ${host} from this device — check the address resolves on this network (VPN, local DNS) and that the certificate is trusted here.`,
    `Browser said "${raw}" · reachability probe failed · DNS, TLS or network`,
  )
}

export async function authenticate(
  serverUrl: string,
  username: string,
  password: string,
): Promise<SavedLibrary> {
  const base = normalizeServerUrl(serverUrl)
  const dev = deviceId()
  let res: Response
  try {
    res = await fetch(`${base}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Emby-Authorization': `MediaBrowser Client="${CLIENT}", Device="Browser", DeviceId="${dev}", Version="${VERSION}"`,
      },
      body: JSON.stringify({ Username: username, Pw: password }),
    })
  } catch (e) {
    throw await explainConnectFailure(base, e)
  }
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
