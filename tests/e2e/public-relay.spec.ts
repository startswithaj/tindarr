// @public — the one test that uses Trystero's real public relay pool, i.e.
// exactly what a deployed FlickFlix does.
//
// Deliberately a single test: the public Nostr relays rate-limit by IP, and
// hammering them is what made a real session fail earlier in this project. It
// runs against its own dev server (PUBLIC_PORT) which has no relay override.
import { test, expect } from '@playwright/test'
import { newPeer, hostOpenRoom, guestJoin, waitForChoosing, expectPlayer, openRoomTab, movieFixtures } from './helpers'

const PUBLIC_URL = `http://localhost:${process.env.PUBLIC_PORT ?? 5196}`

test('@public a guest joins over the public relay pool, as in production', async ({ browser }) => {
  test.slow() // public relays plus ICE take ~20s on a good day

  const host = await newPeer(browser, PUBLIC_URL, 'Hosty', { items: movieFixtures(3) })
  const guest = await newPeer(browser, PUBLIC_URL, 'Guesty', null)

  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)

  // the whole point: discovery over relays we don't control still pairs
  await waitForChoosing(guest.page, 120_000)
  await openRoomTab(host.page)
  await expectPlayer(host.page, 'Guesty', 120_000)

  // and the host is not sitting behind a "relays unreachable" banner
  await expect(host.page.getByText(/Connection service unreachable/)).toHaveCount(0)
})
