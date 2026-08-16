// E1–E12 from docs/TESTING.md — real Trystero, real WebRTC, mock Jellyfin.
import { test, expect } from '@playwright/test'
import {
  newPeer,
  hostOpenRoom,
  guestJoin,
  deadCode,
  expectPlayer,
  openRoomTab,
  openSwipeTab,
  waitForChoosing,
  swipeAll,
  movieFixtures,
  MOCK_SERVER,
  MOCK_USER,
  MOCK_PASSWORD,
} from './helpers'

test('E1 host opens a room, guest joins by code, lobby shows both', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(50) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)

  const code = await hostOpenRoom(host.page, { kind: 'Movies', size: 'Newest 50' })
  await guestJoin(guest.page, code)

  await expectPlayer(host.page, 'Guesty')
  await expectPlayer(host.page, 'Hosty')
  await openRoomTab(guest.page)
  await expectPlayer(guest.page, 'Hosty')
  await expectPlayer(guest.page, 'Guesty')
  await expect(guest.page.locator('.code')).toContainText(code[0])
})

test('E2 #join=CODE deep link prefills and auto-joins', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(4) })
  const code = await hostOpenRoom(host.page)

  const guest = await newPeer(browser, baseURL!, 'Linky', null)
  await guest.page.goto(`${baseURL}/#join=${code}`)

  await openRoomTab(guest.page)
  await expectPlayer(guest.page, 'Hosty')
  await openRoomTab(host.page)
  await expectPlayer(host.page, 'Linky')
  // the hash is cleaned up so a refresh doesn't re-trigger the join
  expect(new URL(guest.page.url()).hash).toBe('')
})

test('E3 both swipe; guest sees no results until done, then matches appear', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(4) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)

  // no start gate: connecting drops the guest straight into choosing
  await waitForChoosing(guest.page)
  await openSwipeTab(host.page)

  // results are gated until you have finished your own titles
  await expect(guest.page.locator('.navitem', { hasText: 'Results' })).toBeDisabled()

  // both say yes to everything so every title matches
  await swipeAll(host.page, () => true)
  await expect(host.page.getByText(/That's all 4 titles/)).toBeVisible()
  await swipeAll(guest.page, () => true)

  // everyone done -> host advances the phase -> matches for both
  await expect(guest.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  await expect(host.page.getByText(/Test Movie/).first()).toBeVisible({ timeout: 60_000 })
})

test('E8 wrong code shows an inline error', async ({ browser, baseURL }) => {
  const guest = await newPeer(browser, baseURL!, 'Lonely', null)
  await guestJoin(guest.page, deadCode()) // valid alphabet, no such room
  // stays on home, where the error lives
  await expect(guest.page.getByText(/isn't active/)).toBeVisible({ timeout: 90_000 })
})

test('E8b malformed code is rejected immediately', async ({ browser, baseURL }) => {
  const guest = await newPeer(browser, baseURL!, 'Lonely', null)
  await guest.page.locator('#joincode').fill('AB')
  await guest.page.getByRole('button', { name: /^Join/ }).click()
  await expect(guest.page.getByText(/isn't active/)).toBeVisible({ timeout: 5_000 })
})

test('E9 empty library and rejected login show inline errors', async ({ browser, baseURL }) => {
  const rejected = await newPeer(browser, baseURL!, 'Nope', { rejectLogin: true })
  await rejected.page.getByRole('button', { name: 'Create room' }).click()
  await rejected.page.locator('#srv').fill(MOCK_SERVER)
  await rejected.page.locator('#usr').fill(MOCK_USER)
  await rejected.page.locator('#pwd').fill('wrong')
  await rejected.page.getByRole('button', { name: /Connect library/ }).click()
  await expect(rejected.page.getByText(/sign-in was rejected/)).toBeVisible()

  const empty = await newPeer(browser, baseURL!, 'Empty', { items: [] })
  await empty.page.getByRole('button', { name: 'Create room' }).click()
  await empty.page.locator('#srv').fill(MOCK_SERVER)
  await empty.page.locator('#usr').fill(MOCK_USER)
  await empty.page.locator('#pwd').fill(MOCK_PASSWORD)
  await empty.page.getByRole('button', { name: /Connect library/ }).click()
  await empty.page.getByRole('button', { name: /Open the room/ }).click()
  await expect(empty.page.getByText(/No unwatched titles found/)).toBeVisible()
})

test('E10 http:// server on an https page warns before any request', async ({ browser }) => {
  // served through the self-signed TLS proxy so the origin really is https
  const httpsURL = `https://localhost:${process.env.HTTPS_PORT ?? 5197}`
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await ctx.newPage()
  await page.goto(httpsURL)
  const peer = { page }

  let requestAttempted = false
  page.on('request', (r) => {
    if (r.url().includes('insecure.local')) requestAttempted = true
  })

  await peer.page.getByRole('button', { name: 'Create room' }).click()
  await peer.page.locator('#srv').fill('http://insecure.local:8096')
  await expect(peer.page.getByText(/browser will block the connection/)).toBeVisible()
  expect(requestAttempted).toBe(false) // warned before anything left the device
  await peer.page.getByRole('button', { name: /Why, and what to do about it/ }).click()
  await expect(peer.page.getByText(/Your server needs HTTPS here/)).toBeVisible()
  await ctx.close()
})

test('E12 share overlay renders a QR and a #join= link', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(3) })
  const code = await hostOpenRoom(host.page)
  await host.page.getByRole('button', { name: 'Share' }).click()
  await expect(host.page.locator('.sharepanel .qr svg')).toBeVisible()
  await expect(host.page.getByText(new RegExp(`#join=${code}`))).toBeVisible()
})
