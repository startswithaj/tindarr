// The TV half of the create flow: picking TV reveals a second choice between
// next episodes of started shows and shows nobody has begun.
import { test, expect } from '@playwright/test'
import {
  newPeer,
  hostOpenRoom,
  nextUpFixtures,
  newShowFixtures,
  MOCK_SERVER,
  MOCK_USER,
  MOCK_PASSWORD,
} from './helpers'

test('the "Which shows?" step only exists for TV', async ({ browser, baseURL }) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', {})

  await host.page.getByRole('button', { name: 'Create room' }).click()
  await host.page.locator('#srv').fill(MOCK_SERVER)
  await host.page.locator('#usr').fill(MOCK_USER)
  await host.page.locator('#pwd').fill(MOCK_PASSWORD)
  await host.page.getByRole('button', { name: /Connect library/ }).click()
  await expect(host.page.getByText('Step 2 of 2')).toBeVisible()

  // Movies is the default and has no second chooser
  await expect(host.page.getByText('Which shows?')).toHaveCount(0)

  await host.page.locator('.kindopt', { hasText: 'TV' }).click()
  await expect(host.page.getByText('Which shows?')).toBeVisible()
  await expect(host.page.locator('.kindopt', { hasText: 'Continue watching' })).toBeVisible()
  await expect(host.page.locator('.kindopt', { hasText: 'New' })).toBeVisible()

  // the tile counts series with any unwatched episode, not just started ones
  await expect(host.page.getByText(/\d+ shows? with unwatched episodes/)).toBeVisible()

  // going back to Movies puts it away again
  await host.page.locator('.kindopt', { hasText: 'Movies' }).click()
  await expect(host.page.getByText('Which shows?')).toHaveCount(0)
})

test('TV / Continue watching offers the next episode of each started show', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { nextUp: nextUpFixtures(4) })
  await hostOpenRoom(host.page, { kind: 'TV', tv: 'continue', size: 'All' })

  await host.page.getByRole('button', { name: 'Start choosing' }).click()
  await expect(host.page.locator('.progress .count')).toContainText('0 / 4')
  // episodes are presented by their show, with the season/episode tag
  await expect(host.page.locator('.tile.top .tile-title')).toHaveText(/Show \d/)
  await expect(host.page.locator('.tile.top')).toContainText(/S1 E\d/)
})

test('TV / New offers unstarted shows, tagged with their first real episode', async ({
  browser,
  baseURL,
}) => {
  const host = await newPeer(browser, baseURL!, 'Hosty', { newShows: newShowFixtures(3) })
  await hostOpenRoom(host.page, { kind: 'TV', tv: 'new', size: 'All' })

  await host.page.getByRole('button', { name: 'Start choosing' }).click()
  await expect(host.page.locator('.progress .count')).toContainText('0 / 3')
  await expect(host.page.locator('.tile.top .tile-title')).toHaveText(/Test Show \d/)
  // the tag comes from the per-show episodes lookup, not an assumed S1 E1
  await expect(host.page.locator('.tile.top')).toContainText('S1 E1')
})
