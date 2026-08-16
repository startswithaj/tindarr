// E5 / E6 — refresh and resume, plus the no-start-gate landing rules and the
// 30-minute session expiry.
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import {
  newPeer,
  hostOpenRoom,
  guestJoin,
  deadCode,
  waitForChoosing,
  openRoomTab,
  openSwipeTab,
  expectPlayer,
  swipeOne,
  movieFixtures,
} from './helpers'

/** A snapshot shaped like the app's own, planted before the app boots. */
function plantSession(
  ctx: BrowserContext,
  over: { role?: 'host' | 'guest'; ageMs?: number; code?: string } = {},
) {
  const { role = 'guest', ageMs = 0, code = 'AB23' } = over
  return ctx.addInitScript(
    ([role, ageMs, code]: [string, number, string]) => {
      const titles = Array.from({ length: 4 }, (_, i) => ({
        id: `m${i + 1}`,
        title: `Test Movie ${i + 1}`,
        year: '2020',
        runtimeMins: 100,
        rating: 7,
        official: 'PG',
        genres: ['Drama'],
        overview: '',
        kind: 'Movie',
      }))
      localStorage.setItem(
        'flickflix:session',
        JSON.stringify({
          savedAt: Date.now() - ageMs,
          code,
          role,
          name: 'Otter',
          kind: 'Movies',
          titles,
          myLog: [{ itemId: 'm1', yes: true, index: 0 }],
          phase: { stage: 'swiping', roundN: 0, pool: [], matches: [], locked: false, seq: 1 },
        }),
      )
    },
    [role, ageMs, code] as [string, number, string],
  )
}

test('E5 guest refreshes mid-swipe, resumes and keeps every swipe', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(6) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  // two decisions, then the phone reloads the page
  await swipeOne(guest.page, true)
  await swipeOne(guest.page, false)
  await expect(guest.page.locator('.progress .count')).toContainText('2 / 6')
  await guest.page.reload()

  // the resume banner offers the session back, with the progress in it
  await expect(guest.page.getByText(new RegExp(`Resume session ${code}`))).toBeVisible()
  await expect(guest.page.getByText(/2\/6 swiped/)).toBeVisible()
  await guest.page.getByRole('button', { name: 'Resume' }).click()

  // resynced from the host: same session, nothing lost, still four to go
  await waitForChoosing(guest.page)
  await expect(guest.page.locator('.progress .count')).toContainText('2 / 6')
  await openRoomTab(guest.page)
  await expectPlayer(guest.page, 'Hosty')
  await expect(guest.page.locator('.code')).toContainText(code[0])

  // and the host still counts exactly one guest, not a ghost second player
  await openRoomTab(host.page)
  await expect(host.page.locator('.player .pname')).toHaveText(['Hosty', 'Guesty', 'Empty seat'])
})

test('E6 host refreshes: guests wait, then the session is re-broadcast', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(4) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  await host.page.reload()
  // the guest notices the host is gone
  await expect(guest.page.getByText(/Waiting for host/)).toBeVisible({ timeout: 60_000 })

  // a resuming host lands on the Room screen, not straight back into choosing
  await expect(host.page.getByText(new RegExp(`Resume session ${code}`))).toBeVisible()
  await host.page.getByRole('button', { name: 'Resume' }).click()
  await expect(host.page.locator('.code')).toBeVisible()
  await expect(host.page.getByRole('button', { name: /choosing/ })).toBeVisible()

  // the guest comes back to life and can carry on
  await expect(guest.page.getByText(/Waiting for host/)).toHaveCount(0, { timeout: 90_000 })
  await openSwipeTab(guest.page)
  await expect(guest.page.locator('.tile.top')).toBeVisible()
})

test('no start gate: the host lands on the Room screen after creating, and taps in', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(4) })
  await hostOpenRoom(host.page)

  // room screen first: code, share, players — and an explicit way in
  await expect(host.page.locator('.code')).toBeVisible()
  const start = host.page.getByRole('button', { name: 'Start choosing' })
  await expect(start).toBeVisible()
  await start.click()
  await expect(host.page.locator('.tile.top')).toBeVisible()

  // once they've actually answered something, the room screen offers a way
  // back in rather than a fresh start
  await swipeOne(host.page, true)
  await openRoomTab(host.page)
  await expect(host.page.getByRole('button', { name: 'Back to choosing' })).toBeVisible()
})

test('a resuming host lands on the Room screen too', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext()
  await plantSession(ctx, { role: 'host', code: 'HST1' })
  const page = await ctx.newPage()
  await page.goto(baseURL!)

  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.locator('.code')).toContainText('H')
  await expect(page.getByRole('button', { name: /choosing/ })).toBeVisible()
  await ctx.close()
})

test('a resuming guest goes back to where they were, not to a room screen', async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext()
  await plantSession(ctx, { role: 'guest', code: 'GST1' })
  const page = await ctx.newPage()
  await page.goto(baseURL!)

  await page.getByRole('button', { name: 'Resume' }).click()
  // straight back to choosing, with the swipe already counted
  await expect(page.locator('.progress .count')).toContainText('1 / 4')
  await ctx.close()
})

test('host "Start new" from the resume banner opens the connect step', async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext()
  await plantSession(ctx, { role: 'host', code: 'HST2' })
  const page = await ctx.newPage()
  await page.goto(baseURL!)

  await page.getByRole('button', { name: 'Start new' }).click()
  // a new room needs their library, so they land on sign-in, not the home card
  await expect(page.locator('#srv')).toBeVisible()
  await expect(page.getByText('Step 1 of 2')).toBeVisible()
  await expect(page.getByText(/Resume session/)).toHaveCount(0)
  await ctx.close()
})

test('guest "Start new" just clears the banner and leaves the join field', async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext()
  await plantSession(ctx, { role: 'guest', code: 'GST2' })
  const page = await ctx.newPage()
  await page.goto(baseURL!)

  await page.getByRole('button', { name: 'Start new' }).click()
  await expect(page.locator('#joincode')).toBeVisible()
  await expect(page.locator('#srv')).toHaveCount(0)
  await expect(page.getByText(/Resume session/)).toHaveCount(0)

  // the snapshot itself is dropped, so it cannot come back
  // (asserted on storage rather than by reloading: the planted session is
  // installed by an init script that would simply re-plant it)
  expect(await page.evaluate(() => localStorage.getItem('flickflix:session'))).toBeNull()
  await ctx.close()
})

test('a session expires 30 minutes after the last activity', async ({ browser, baseURL }) => {
  // 29 minutes idle: still offered
  const fresh = await browser.newContext()
  await plantSession(fresh, { ageMs: 29 * 60 * 1000, code: 'FRSH' })
  const freshPage = await fresh.newPage()
  await freshPage.goto(baseURL!)
  await expect(freshPage.getByText(/Resume session FRSH/)).toBeVisible()
  await fresh.close()

  // 31 minutes idle: gone, and the snapshot is cleared rather than hidden
  const stale = await browser.newContext()
  await plantSession(stale, { ageMs: 31 * 60 * 1000, code: 'STAL' })
  const stalePage = await stale.newPage()
  await stalePage.goto(baseURL!)
  await expect(stalePage.getByRole('button', { name: 'Create room' })).toBeVisible()
  await expect(stalePage.getByText(/Resume session/)).toHaveCount(0)
  expect(await stalePage.evaluate(() => localStorage.getItem('flickflix:session'))).toBeNull()
  await stale.close()
})

test('a failed join clears the attempt, so the resume banner comes back', async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext()
  await plantSession(ctx, { role: 'guest', code: 'KEEP' })
  await ctx.addInitScript(() => localStorage.setItem('flickflix:introSeen', '1'))
  const page: Page = await ctx.newPage()
  await page.goto(baseURL!)
  await expect(page.getByText(/Resume session KEEP/)).toBeVisible()

  // join a room that doesn't exist; the attempt must not swallow the session
  await page.locator('#joincode').fill(deadCode())
  await page.getByRole('button', { name: /^Join/ }).click()
  await expect(page.getByText(/isn't active/)).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText(/Resume session KEEP/)).toBeVisible()
  await ctx.close()
})
