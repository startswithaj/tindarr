// E4 — elimination rounds: quota-stopped re-swipe, tap-to-keep grid,
// face-off, winner + runners-up. Two real peers, mock Jellyfin.
import { test, expect, type Page } from '@playwright/test'
import {
  newPeer,
  hostOpenRoom,
  guestJoin,
  waitForChoosing,
  openSwipeTab,
  swipeAll,
  swipeOne,
  movieFixtures,
} from './helpers'

/** Both peers say yes to everything, so every title becomes a match. */
async function bothSwipeYes(host: Page, guest: Page) {
  await openSwipeTab(host)
  await Promise.all([swipeAll(host, () => true), swipeAll(guest, () => true)])
  await expect(host.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  await expect(guest.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
}

/**
 * A row in the tap-to-keep grid, found by its exact title — a substring match
 * would let "Test Movie 1" also hit "Test Movie 10".
 */
function gridRow(page: Page, title: string) {
  return page.locator('.row.elim').filter({ has: page.getByText(title, { exact: true }) }).first()
}

test('E4 full elimination: quota-stopped re-swipe → grid → face-off → winner', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(12) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  // "All", not the default Newest 10 — this scenario needs a pool above the
  // ten-title threshold so the round uses the re-swipe mode, not the grid
  const code = await hostOpenRoom(host.page, { size: 'All' })
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  await bothSwipeYes(host.page, guest.page)
  await expect(host.page.getByText('12 of 12')).toBeVisible()

  // ---- round 1: pool of 12 → re-swipe with a keep quota of 6
  // no button any more: the host advances on its own after a short beat
  for (const page of [host.page, guest.page]) {
    await expect(page.getByRole('heading', { name: 'Keep 6' })).toBeVisible({ timeout: 60_000 })
    // The label carries a real, advancing round number rather than a constant.
    // Counting includes the opening swipe as round 1, so the first elimination
    // pass is round 2 — and the header pill must say the same thing as the
    // badge, which is exactly what used to disagree.
    await expect(page.locator('.badge.round')).toHaveText('Round 2')
    await expect(page.locator('.searchbar')).toContainText('Round 2')
    await expect(page.locator('.budget')).toContainText('0 of 6')
  }

  // Spending the last yes ends the pass immediately: six yeses, and the
  // remaining six titles auto-pass rather than being swiped through.
  const expectedKeeps = [
    'Test Movie 1', 'Test Movie 2', 'Test Movie 3',
    'Test Movie 4', 'Test Movie 5', 'Test Movie 6',
  ]
  const spendAllYeses = async (page: Page) => {
    const kept: string[] = []
    for (let i = 0; i < 6; i++) kept.push((await swipeOne(page, true))!)
    expect(kept).toEqual(expectedKeeps)
    await expect(page.locator('.tile.top')).toHaveCount(0) // pass over, nothing left to swipe
  }

  await spendAllYeses(host.page)
  // the host is done early and waits — the six unseen titles passed themselves
  await expect(host.page.getByText('Locked in.')).toBeVisible({ timeout: 30_000 })
  // (only asserted for the first player to finish: once the last one locks in,
  // every keep is accounted for and the round advances immediately)
  await spendAllYeses(guest.page)

  // ---- round 2: six survivors → tap-to-keep grid, quota 3, keeps reset
  for (const page of [host.page, guest.page]) {
    await expect(page.getByRole('heading', { name: 'Keep 3' })).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.badge.round')).toHaveText('Round 3')
    // the invariant: the two places that show a round number never disagree
    await expect(page.locator('.searchbar')).toContainText('Round 3')
    // the previous round's keeps must not carry over, or a guest arrives
    // already locked in and waits forever
    await expect(page.locator('.budget')).toContainText('0 of 3')
    await expect(page.getByText('Locked in.')).toHaveCount(0)
    await expect(page.locator('.row.elim')).toHaveCount(6)
  }

  for (const page of [host.page, guest.page]) {
    await gridRow(page, 'Test Movie 1').click()
    await gridRow(page, 'Test Movie 2').click()
    await expect(page.locator('.budget')).toContainText('2 of 3')
    await page.getByRole('button', { name: /^Lock in my 2/ }).click()
  }

  // ---- face-off: two survivors, shown as title / VS / title
  for (const page of [host.page, guest.page]) {
    await expect(page.getByRole('heading', { name: 'The face-off' })).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.faceoff .vs')).toHaveText('VS')
    await expect(page.locator('.faceoff .foname')).toHaveText(['Test Movie 1', 'Test Movie 2'])
  }

  // both vote for the same title — a clear majority, no tie-break involved
  for (const page of [host.page, guest.page]) {
    await page.locator('.foopt', { hasText: 'Test Movie 1' }).click()
  }

  // ---- winner + runners-up, in elimination order
  for (const page of [host.page, guest.page]) {
    await expect(page.getByText("Tonight you're watching")).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.winner-title')).toHaveText('Test Movie 1')
    // face-off loser first, then the most recently cut titles
    await expect(page.getByRole('heading', { name: 'Runners-up' })).toBeVisible()
    const runners = await page.locator('.section-head:has-text("Runners-up") ~ .row .rt').allInnerTexts()
    expect(runners[0]).toBe('Test Movie 2')
    expect(runners).toContain('Test Movie 12') // cut in round 1
    expect(runners).not.toContain('Test Movie 1')
  }
  await expect(host.page.locator('.searchbar')).toContainText('Winner')
})

test('E4b a pool of ten or fewer goes straight to the tap grid, and the quota is enforced', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(8) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  await bothSwipeYes(host.page, guest.page)
  // no button any more: the host advances on its own after a short beat

  // 8 ≤ 10, so no re-swipe: the grid, with a quota of 4
  await expect(host.page.getByRole('heading', { name: 'Keep 4' })).toBeVisible({ timeout: 60_000 })
  await expect(host.page.locator('.tile.top')).toHaveCount(0)
  await expect(host.page.locator('.row.elim')).toHaveCount(8)

  for (let i = 1; i <= 4; i++) await gridRow(host.page, `Test Movie ${i}`).click()
  await expect(host.page.locator('.budget')).toContainText('4 of 4')

  // a fifth keep is refused, not silently accepted
  await gridRow(host.page, 'Test Movie 5').click()
  await expect(host.page.locator('.budget')).toContainText('4 of 4')
  await expect(gridRow(host.page, 'Test Movie 5')).not.toHaveClass(/kept/)

  // tapping a kept title again releases it
  await gridRow(host.page, 'Test Movie 4').click()
  await expect(host.page.locator('.budget')).toContainText('3 of 4')
})

test('E4c a single match skips the rounds and wins outright', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(3) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  // only "Test Movie 2" gets a yes from both
  await openSwipeTab(host.page)
  await Promise.all([
    swipeAll(host.page, (t) => t === 'Test Movie 2'),
    swipeAll(guest.page, (t) => t !== 'Test Movie 3'),
  ])

  await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  await expect(host.page.locator('.row .rt')).toHaveText(['Test Movie 2'])
  // the face-off starts by itself once everyone is done

  for (const page of [host.page, guest.page]) {
    await expect(page.getByText("Tonight you're watching")).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('.winner-title')).toHaveText('Test Movie 2')
  }
})

test('E4e a tied face-off flips a coin, and both peers see the same winner', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(2) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  await bothSwipeYes(host.page, guest.page)
  // the face-off starts by itself once everyone is done
  for (const page of [host.page, guest.page]) {
    await expect(page.getByRole('heading', { name: 'The face-off' })).toBeVisible({ timeout: 60_000 })
  }

  // one vote each, in opposite directions: dead even
  await host.page.locator('.foopt', { hasText: 'Test Movie 1' }).click()
  await guest.page.locator('.foopt', { hasText: 'Test Movie 2' }).click()

  // the tie is shown, not silently resolved
  for (const page of [host.page, guest.page]) {
    await expect(page.getByText("It's a tie!")).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText('Flipping a coin…')).toBeVisible()
  }

  // then one reveal — and crucially the same one on both devices, because the
  // host flips once and broadcasts the result
  const winners: string[] = []
  for (const page of [host.page, guest.page]) {
    await expect(page.getByText("Tonight you're watching")).toBeVisible({ timeout: 60_000 })
    winners.push(await page.locator('.winner-title').innerText())
  }
  expect(winners[0]).toBe(winners[1])
  expect(['Test Movie 1', 'Test Movie 2']).toContain(winners[0])
})

test('E4d nobody agrees on anything → the no-match ending', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { items: movieFixtures(2) })
  const guest = await newPeer(browser, baseURL!, 'Guesty', null)
  const code = await hostOpenRoom(host.page)
  await guestJoin(guest.page, code)
  await waitForChoosing(guest.page)

  await openSwipeTab(host.page)
  await Promise.all([
    swipeAll(host.page, (t) => t === 'Test Movie 1'),
    swipeAll(guest.page, (t) => t === 'Test Movie 2'),
  ])

  await expect(host.page.getByText('Preliminary matches')).toBeVisible({ timeout: 60_000 })
  // nothing to click: the session ends itself when there is nothing to keep
  for (const page of [host.page, guest.page]) {
    await expect(page.getByText('Nobody agreed on anything')).toBeVisible({ timeout: 60_000 })
  }
})
