// Cross-engine pairing: the host is Chromium, the guest is WebKit — the real
// "someone joins from an iPhone" case, and the one that catches Safari's
// WebRTC quirks. Chromium needs --disable-features=WebRtcHideLocalIpsWithMdns
// (set in playwright.config.ts) or ICE never completes against another engine.
import { test, expect, webkit } from '@playwright/test'
import {
  newPeer,
  hostOpenRoom,
  guestJoin,
  waitForChoosing,
  openRoomTab,
  openSwipeTab,
  expectPlayer,
  swipeAll,
  movieFixtures,
} from './helpers'

test('a WebKit guest pairs with a Chromium host and plays through to matches', async ({
  browser,
  baseURL,
}) => {
  test.slow() // two engines, real ICE — the handshake needs room

  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(4) })
  const code = await hostOpenRoom(host.page)

  const wk = await webkit.launch()
  try {
    const ctx = await wk.newContext({ viewport: { width: 390, height: 844 } })
    await ctx.addInitScript(() => localStorage.setItem('flickflix:name', 'Safari'))
    await ctx.addInitScript(() => localStorage.setItem('flickflix:introSeen', '1'))
    const guest = await ctx.newPage()
    guest.on('pageerror', (e) => console.log('[webkit] PAGEERROR', e.message))
    await guest.goto(baseURL!)

    await guestJoin(guest, code)

    // the data channel really opened: the guest received the host's titles
    await waitForChoosing(guest)
    await expect(guest.locator('.progress .count')).toContainText('0 / 4')

    // and both sides see each other in the room
    await openRoomTab(guest)
    await expectPlayer(guest, 'Hosty')
    await openRoomTab(host.page)
    await expectPlayer(host.page, 'Safari')

    // swipes travel back over the channel and become matches
    await openSwipeTab(guest)
    await openSwipeTab(host.page)
    await Promise.all([swipeAll(host.page, () => true), swipeAll(guest, () => true)])

    await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 90_000 })
    await expect(host.page.locator('.row .rt')).toHaveCount(4, { timeout: 90_000 })
    await expect(guest.getByText('Preliminary matches')).toBeVisible({ timeout: 90_000 })
  } finally {
    await wk.close()
  }
})
