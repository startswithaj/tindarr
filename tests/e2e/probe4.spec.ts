import { test, expect } from '@playwright/test'
import { newPeer, hostOpenRoom, guestJoin, waitForChoosing, openSwipeTab, swipeAll, swipeOne, movieFixtures } from './helpers'

test('probe4 round quota', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(12) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page, { size: 'All' })
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)
  await openSwipeTab(host.page)
  await Promise.all([swipeAll(host.page, () => true), swipeAll(guest.page, () => true)])
  await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  await host.page.getByRole('button', { name: 'Start next round' }).click()
  await expect(host.page.getByRole('heading', { name: 'Keep 6' })).toBeVisible({ timeout: 60_000 })
  await expect(guest.page.getByRole('heading', { name: 'Keep 6' })).toBeVisible({ timeout: 60_000 })

  // who does the host think is here, and are they connected?
  await host.page.locator('.navitem', { hasText: 'Room' }).click()
  console.log('HOST ROOM:', (await host.page.locator('.pane').innerText()).replace(/\n/g, ' | ').slice(0, 300))
  await host.page.locator('.navitem', { hasText: 'Results' }).click()

  for (let i = 0; i < 6; i++) {
    const t = await swipeOne(host.page, true)
    console.log(`yes ${i} (${t}) -> host: ${(await host.page.locator('.pane').innerText()).replace(/\n/g, ' | ').slice(0, 90)}`)
    console.log(`            guest: ${(await guest.page.locator('.pane').innerText()).replace(/\n/g, ' | ').slice(0, 90)}`)
  }
})
