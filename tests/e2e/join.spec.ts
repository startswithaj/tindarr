// E7 and the three ways a join can fail: relay unreachable, dead code, locked
// room. Late joining stays open right up until elimination starts.
import { test, expect, type Browser, type WebSocketRoute } from '@playwright/test'
import {
  newPeer,
  hostOpenRoom,
  guestJoin,
  deadCode,
  waitForChoosing,
  openSwipeTab,
  openRoomTab,
  swipeOne,
  expectPlayer,
  swipeAll,
  movieFixtures,
  mockJellyfin,
  RELAY_URL,
} from './helpers'

// Matches the relay socket whatever path Trystero opens it on (it connects to
// ws://host:port, which the browser reports as ".../"), so an exact-URL
// pattern would silently never match and the test would pass for the wrong
// reason.
const RELAY_WS = new RegExp(`^${RELAY_URL.replace('http://', 'ws://')}/?$`)

test('E7 a late joiner mid-swipe is let in, and matches then need their yes too', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(4) })
  const code = await hostOpenRoom(host.page)

  // the host is still going: two answered, two to go. (The host must not be
  // finished — everyone being done now auto-advances the session, which locks
  // the room and would turn the latecomer away for the right reason but the
  // wrong test.)
  await openSwipeTab(host.page)
  await swipeOne(host.page, true)
  await swipeOne(host.page, true)

  // someone else arrives while the swiping is still going on
  const late = await newPeer(browser, baseURL!, 'Lately', null)
  await guestJoin(late.page, code)
  await waitForChoosing(late.page) // lands in choosing, with the host's titles
  await expect(late.page.getByText(/Session in progress/)).toHaveCount(0)
  await expect(late.page.locator('.progress .count')).toContainText('0 / 4')
  await openRoomTab(host.page)
  await expectPlayer(host.page, 'Lately')

  // host says yes to everything; the latecomer only wants the first two
  await openSwipeTab(host.page)
  await swipeAll(host.page, () => true)
  await swipeAll(late.page, (t) => t === 'Test Movie 1' || t === 'Test Movie 2')

  // a match needs the latecomer's yes too, so the two they passed on are gone
  // — with exactly two left, the session goes to the face-off by itself
  for (const page of [host.page, late.page]) {
    await expect(page.getByRole('heading', { name: 'The face-off' })).toBeVisible({ timeout: 90_000 })
    await expect(page.locator('.faceoff .foname')).toHaveText(['Test Movie 1', 'Test Movie 2'])
  }
})

test('E7b once elimination starts the room locks and turns latecomers away', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(6) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  await openSwipeTab(host.page)
  await Promise.all([swipeAll(host.page, () => true), swipeAll(guest.page, () => true)])
  await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })

  // elimination begins — the room locks
  // elimination starts automatically a beat after everyone finishes
  await expect(host.page.getByRole('heading', { name: 'Keep 3' })).toBeVisible({ timeout: 60_000 })

  const late = await newPeer(browser, baseURL!, 'Toolate', null)
  await guestJoin(late.page, code)

  // the host refuses them: no titles ever arrive, and the attempt is dropped
  // (the pill falls back to "Not connected" once the join is undone)
  await expect(late.page.locator('.searchbar')).toHaveText('Not connected', { timeout: 90_000 })
  await expect(late.page.locator('.tile.top')).toHaveCount(0) // never got in
})

// The other half of E7b: the refusal has to be explained to the person, not
// just enforced. This used to leave them on a dead Room screen with a spinner
// (the copy only rendered on home); refused guests are now routed back there.
test('a locked-out latecomer is told the session is in progress', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(6) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  await openSwipeTab(host.page)
  await Promise.all([swipeAll(host.page, () => true), swipeAll(guest.page, () => true)])
  await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  // elimination starts automatically a beat after everyone finishes
  await expect(host.page.getByRole('heading', { name: 'Keep 3' })).toBeVisible({ timeout: 60_000 })

  const late = await newPeer(browser, baseURL!, 'Toolate', null)
  await guestJoin(late.page, code)
  await expect(late.page.getByText(/Session in progress/)).toBeVisible({ timeout: 90_000 })
})

/**
 * A page whose signaling relay is unreachable: every relay socket is closed on
 * contact. The route has to be installed before the first navigation, or the
 * app's own socket escapes it and the test silently exercises a healthy relay.
 */
async function pageWithDeadRelays(browser: Browser, baseURL: string, name: string, mock = false) {
  const ctx = await browser.newContext()
  await ctx.addInitScript((n: string) => localStorage.setItem('flickflix:name', n), name)
  await ctx.addInitScript(() => localStorage.setItem('flickflix:introSeen', '1'))
  const page = await ctx.newPage()
  await page.routeWebSocket(RELAY_WS, (ws: WebSocketRoute) => ws.close())
  if (mock) await mockJellyfin(page, { items: movieFixtures(3) })
  await page.goto(baseURL)
  return { ctx, page }
}

test('joining with the connection service down says so, rather than blaming the code', async ({
  browser,
  baseURL,
}) => {
  const guest = await pageWithDeadRelays(browser, baseURL!, 'Offliner')

  await guestJoin(guest.page, 'ABCD')
  await expect(guest.page.getByText(/Can't reach the connection service/)).toBeVisible({
    timeout: 90_000,
  })
  // the dead-code wording must not appear — it would send them chasing a new code
  await expect(guest.page.getByText(/isn't active/)).toHaveCount(0)
  await guest.ctx.close()
})

test('a host whose relays are down is told players cannot join', async ({ browser, baseURL }) => {
  const host = await pageWithDeadRelays(browser, baseURL!, 'Hosty', true)

  await hostOpenRoom(host.page)
  // the host is told their room is unreachable, not left wondering why nobody
  // arrives; the room chip agrees with the banner
  await expect(host.page.getByText(/Room unreachable — players can't join/)).toBeVisible({
    timeout: 60_000,
  })
  await expect(host.page.locator('.status', { hasText: 'Unreachable' })).toBeVisible()
  await host.ctx.close()
})

test('the three join failures are worded differently from each other', async ({
  browser,
  baseURL,
}) => {
  // dead code: relays fine, nobody answers
  const dead = await newPeer(browser, baseURL!, 'Deadcode', null)
  await guestJoin(dead.page, deadCode())
  await expect(dead.page.getByText(/That code isn't active/)).toBeVisible({ timeout: 90_000 })
  await expect(dead.page.getByText(/connection service/)).toHaveCount(0)
  await expect(dead.page.getByText(/Session in progress/)).toHaveCount(0)
})
