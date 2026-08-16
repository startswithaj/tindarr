import { test, expect } from '@playwright/test'
import { newPeer, hostOpenRoom, movieFixtures, guestJoin } from './helpers'

// Verification for the reported "join rejected while host on Results" bug:
// on a clean local relay a guest joining while the host sits on the Results
// (matches) stage must get in — the field failure was relay rate-limiting,
// not stage gating.
test('late join while host is on results still gets the titles', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(1) })
  const code = await hostOpenRoom(host.page, { kind: 'Movies' })

  // one title, one yes → host is done → auto-advance to matches (Results)
  await host.page.locator('.navitem', { hasText: 'Swipe' }).click()
  await host.page.getByRole('button', { name: "Yes, I'd watch this" }).first().click({ force: true })
  await expect(host.page.getByText(/Preliminary matches/)).toBeVisible({ timeout: 30_000 })

  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  await guestJoin(guest.page, code)

  // the late joiner must receive the title list and be able to swipe
  await expect(guest.page.locator('.tile.top')).toBeVisible({ timeout: 90_000 })
  await expect(guest.page.getByText(/isn't active/)).toHaveCount(0)
})
