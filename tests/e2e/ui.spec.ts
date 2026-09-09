// E11 plus the small rules that are easy to regress: the first-run explainer,
// the sign-in guards, the saved-library shortcut, the native share button and
// the house style (no card-dealer language, exact tagline).
import { test, expect, type BrowserContext } from '@playwright/test'
import {
  newPeer,
  hostOpenRoom,
  guestJoin,
  waitForChoosing,
  openSwipeTab,
  openRoomTab,
  swipeAll,
  movieFixtures,
  mockJellyfin,
  MOCK_SERVER,
  MOCK_USER,
  MOCK_PASSWORD,
} from './helpers'

test('E11 leaving with "Start new session" tells the other player, by name', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(2) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  // drive to an ending that offers the real leave button: nobody agrees
  await openSwipeTab(host.page)
  await Promise.all([
    swipeAll(host.page, (t) => t === 'Test Movie 1'),
    swipeAll(guest.page, (t) => t === 'Test Movie 2'),
  ])
  await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  // the ending arrives on its own
  await expect(guest.page.getByText('Nobody agreed on anything')).toBeVisible({ timeout: 60_000 })

  // the guest leaves properly — this is the path that sends the goodbye
  await guest.page.getByRole('button', { name: 'Start new session' }).click()

  await expect(host.page.getByText('Guesty left the session')).toBeVisible({ timeout: 90_000 })
  await host.page.getByRole('button', { name: 'OK' }).click()
  await expect(host.page.getByText('Guesty left the session')).toHaveCount(0)

  // and the leaver is back at square one, ready to join something else
  await expect(guest.page.locator('#joincode')).toBeVisible()
})

test('the first-run explainer appears once, and "don\'t show me again" sticks', async ({
  browser,
  baseURL,
}) => {
  const ctx = await browser.newContext()
  await ctx.addInitScript(() => localStorage.setItem('flickflix:name', 'Hosty'))
  const page = await ctx.newPage()
  await mockJellyfin(page, { items: movieFixtures(4) })
  await page.goto(baseURL!)

  await hostOpenRoom(page)
  await page.getByRole('button', { name: 'Start choosing' }).click()

  // the three-pass explainer greets a first-time device
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('Three passes, tops')).toBeVisible()
  await expect(page.locator('.passlist li')).toHaveCount(3)

  // dismissing without the tick leaves it armed for next time
  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(page.getByText('Three passes, tops')).toHaveCount(0)
  await expect(page.locator('.tile.top')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Resume' }).click()
  await page.locator('.navitem', { hasText: 'Swipe' }).click()
  await expect(page.getByText('Three passes, tops')).toBeVisible()

  // this time, tick it
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Got it' }).click()
  expect(await page.evaluate(() => localStorage.getItem('flickflix:introSeen'))).toBe('1')

  await page.reload()
  await page.getByRole('button', { name: 'Resume' }).click()
  await page.locator('.navitem', { hasText: 'Swipe' }).click()
  await expect(page.locator('.tile.top')).toBeVisible()
  await expect(page.getByText('Three passes, tops')).toHaveCount(0)
  await ctx.close()
})

test('sign-in refuses an empty password instead of bouncing off the server', async ({
  browser,
  baseURL,
}) => {
  const peer = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(2) })
  let authAttempted = false
  peer.page.on('request', (r) => {
    if (r.url().includes('AuthenticateByName')) authAttempted = true
  })

  await peer.page.getByRole('button', { name: 'Create room' }).click()
  await expect(peer.page.locator('#pwd')).toHaveAttribute('placeholder', 'Password')
  await peer.page.locator('#srv').fill(MOCK_SERVER)
  await peer.page.locator('#usr').fill(MOCK_USER)
  await peer.page.getByRole('button', { name: /Connect library/ }).click()

  await expect(peer.page.getByText('Enter your password')).toBeVisible()
  expect(authAttempted).toBe(false) // nothing left the device

  // filling it in clears the way
  await peer.page.locator('#pwd').fill(MOCK_PASSWORD)
  await peer.page.getByRole('button', { name: /Connect library/ }).click()
  await expect(peer.page.getByText('Step 2 of 2')).toBeVisible()
})

test('"Use saved" reuses the token and never asks the server again', async ({
  browser,
  baseURL,
}) => {
  const ctx: BrowserContext = await browser.newContext()
  await ctx.addInitScript(() => localStorage.setItem('flickflix:name', 'Hosty'))
  await ctx.addInitScript(() => localStorage.setItem('flickflix:introSeen', '1'))
  // a library saved by an earlier sign-in: token only, no password anywhere
  await ctx.addInitScript((server: string) => {
    localStorage.setItem(
      'flickflix:library',
      JSON.stringify({
        serverUrl: server,
        username: 'tester',
        token: 'mock-token',
        userId: 'mock-user-id',
        deviceId: 'dev-1',
      }),
    )
  }, MOCK_SERVER)
  const page = await ctx.newPage()
  await mockJellyfin(page, { items: movieFixtures(4) })
  let authAttempted = false
  page.on('request', (r) => {
    if (r.url().includes('AuthenticateByName')) authAttempted = true
  })
  await page.goto(baseURL!)

  await page.getByRole('button', { name: 'Create room' }).click()
  await expect(page.getByText('Welcome back, tester')).toBeVisible()
  // no stored password to prefill — the field is empty and unused
  await expect(page.locator('#pwd')).toHaveValue('')

  await page.getByRole('button', { name: 'Use saved' }).click()
  await expect(page.getByText('Step 2 of 2')).toBeVisible()
  await page.getByRole('button', { name: /Open the room/ }).click()
  await expect(page.locator('.code')).toBeVisible({ timeout: 60_000 })

  expect(authAttempted).toBe(false) // the saved token did all the work

  // "Forget" drops it again
  await page.locator('.navitem', { hasText: 'Home' }).click()
  await page.getByRole('button', { name: 'Create room' }).click()
  await page.getByRole('button', { name: 'Forget' }).click()
  await expect(page.getByText('Welcome back')).toHaveCount(0)
  await ctx.close()
})

test('the native share button is feature-detected, not assumed', async ({ browser, baseURL }) => {
  // no navigator.share (desktop Chromium): only the QR and the link
  const plain = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(3) })
  await hostOpenRoom(plain.page)
  await plain.page.getByRole('button', { name: 'Share' }).click()
  await expect(plain.page.locator('.sharepanel .qr svg')).toBeVisible()
  await expect(plain.page.getByRole('button', { name: 'Send the link' })).toHaveCount(0)

  // a device that has it gets the button, wired to the room's join link
  const ctx = await browser.newContext()
  await ctx.addInitScript(() => localStorage.setItem('flickflix:name', 'Sharer'))
  await ctx.addInitScript(() => localStorage.setItem('flickflix:introSeen', '1'))
  await ctx.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(navigator as any).share = (data: unknown) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(window as any).__shared = data
      return Promise.resolve()
    }
  })
  const page = await ctx.newPage()
  await mockJellyfin(page, { items: movieFixtures(3) })
  await page.goto(baseURL!)
  const code = await hostOpenRoom(page)

  await page.getByRole('button', { name: 'Share' }).click()
  await page.getByRole('button', { name: 'Send the link' }).click()
  const shared = await page.evaluate(() => (window as unknown as { __shared: { url: string; text: string } }).__shared)
  expect(shared.url).toContain(`#join=${code}`)
  expect(shared.text).toContain(code)
  await ctx.close()
})

test('the top tile shows the description over the poster, and a tap opens the full text', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(3) })
  await hostOpenRoom(host.page)
  await host.page.locator('.navitem', { hasText: 'Swipe' }).click()
  const overview = host.page.locator('.tile.top .tile-overview')
  await expect(overview).toHaveText(/Fixture overview for movie \d/)
  await expect(overview).toHaveAttribute('aria-expanded', 'false')
  await overview.click()
  await expect(overview).toHaveAttribute('aria-expanded', 'true')
  // a tap on the description is not a swipe: the same title is still on top
  await expect(overview).toHaveText(/Fixture overview for movie \d/)
  await host.ctx.close()
})

test('house style: the tagline is verbatim and no card-dealer language survives', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(4) })

  await expect(host.page.getByText('Swipe. Match. Watch.', { exact: true })).toBeVisible()

  const banned = /\b(decks?|deals?|dealing|dealt|cards?)\b/i
  const screens: string[] = []
  screens.push(await host.page.locator('body').innerText())

  await hostOpenRoom(host.page)
  screens.push(await host.page.locator('body').innerText())

  await host.page.getByRole('button', { name: 'Share' }).click()
  screens.push(await host.page.locator('body').innerText())
  await host.page.getByRole('button', { name: 'Done' }).click()

  await openSwipeTab(host.page)
  screens.push(await host.page.locator('body').innerText())

  for (const text of screens) {
    const hit = text.match(banned)
    expect(hit ? `${hit[0]} in: ${text.slice(0, 120)}` : null).toBeNull()
  }

  // and the words the app should be using instead
  await openRoomTab(host.page)
  await expect(host.page.getByText('unwatched').first()).toBeVisible()
})
