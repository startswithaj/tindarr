import { test, expect } from '@playwright/test'
import { newPeer, hostOpenRoom, guestJoin, expectPlayer, movieFixtures } from './helpers'

// Regression test for the reported bug: a guest joins fine, then never gets
// into choosing titles.
//
// The cause only shows up at realistic signaling latency. Loopback pairs peers
// in ~150ms; public Nostr relays plus ICE take ~20s, and the guest used to
// declare the code dead at 12s and tear its own room down while sitting on the
// lobby screen, where that error was never rendered.
//
// This runs against a dedicated app + relay pair whose delivery is delayed to
// that latency (SLOW_PORT in playwright.config.ts). It used to slow the shared
// relay through its /delay endpoint instead, which forced the entire suite to
// run one test at a time.
const SLOW_URL = `http://localhost:${process.env.SLOW_PORT ?? 5194}`

test('slow signaling: host start still reaches the guest', async ({ browser }) => {
  test.slow() // 9s per signaling hop, by design

  const host = await newPeer(browser, SLOW_URL, 'Hosty', { items: movieFixtures(6), posters: true })
  const guest = await newPeer(browser, SLOW_URL, 'Guesty', null)

  const code = await hostOpenRoom(host.page, { size: 'All' })
  await guestJoin(guest.page, code)

  await expectPlayer(host.page, 'Guesty')

  await expect(guest.page.getByText(/Test Movie/).first()).toBeVisible({ timeout: 90_000 })
  await expect(guest.page.locator('.progress .count')).toContainText('0 / 6')
})
