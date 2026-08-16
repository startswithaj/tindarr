// @lan — the live Jellyfin path. Credentials come from /Users/jake/Dev/flickflix/.env
// via the environment and are never written anywhere; only the host ever sees
// them. Signaling still uses the LOCAL relay, so this measures Jellyfin and
// WebRTC, not the public relay pool. Skipped unless the server answers.
import { test, expect } from '@playwright/test'
import { config as loadEnv } from 'dotenv'
import {
  newPeer,
  guestJoin,
  waitForChoosing,
  openRoomTab,
  openSwipeTab,
  expectPlayer,
  swipeAll,
} from './helpers'

loadEnv({ path: '/Users/jake/Dev/flickflix/.env', quiet: true })

const URL_ = process.env.JELLYFIN_URL ?? ''
const USER = process.env.JELLYFIN_USER ?? ''
const PASS = process.env.JELLYFIN_PASSWORD ?? ''

/** Is the real server actually reachable from here? LAN-only, so often not. */
async function serverUp(): Promise<boolean> {
  if (!URL_ || !USER || !PASS) return false
  try {
    const res = await fetch(`${URL_.replace(/\/+$/, '')}/System/Info/Public`, {
      signal: AbortSignal.timeout(5000),
    })
    return res.ok
  } catch {
    return false
  }
}

test.describe('@lan live Jellyfin', () => {
  test.slow()

  test('host signs in to the real server and two peers swipe its unwatched movies', async ({
    browser,
    baseURL,
  }) => {
    test.skip(!(await serverUp()), 'live Jellyfin not reachable (needs the LAN + .env)')

    // no route interception: this talks to the real server
    const host = await newPeer(browser, baseURL!, 'Hosty', null)
    const guest = await newPeer(browser, baseURL!, 'Guesty', null)

    await host.page.getByRole('button', { name: 'Create room' }).click()
    await host.page.locator('#srv').fill(URL_)
    await host.page.locator('#usr').fill(USER)
    await host.page.locator('#pwd').fill(PASS)
    await host.page.getByRole('button', { name: /Connect library/ }).click()

    // real library, real counts on the pick-a-type step
    await expect(host.page.getByText('Step 2 of 2')).toBeVisible({ timeout: 60_000 })
    await expect(host.page.getByText(/\d+ unwatched movies?/)).toBeVisible({ timeout: 60_000 })

    // keep it small: ten newest unwatched movies
    await host.page.getByRole('button', { name: 'Newest 10', exact: true }).click()
    await host.page.getByRole('button', { name: /Open the room/ }).click()
    await expect(host.page.locator('.code')).toBeVisible({ timeout: 90_000 })
    const code = (await host.page.locator('.code').innerText()).replace(/\s/g, '')

    // real titles arrived
    await host.page.getByRole('button', { name: 'Start choosing' }).click()
    await expect(host.page.locator('.tile.top')).toBeVisible({ timeout: 90_000 })
    const first = await host.page.locator('.tile.top .tile-title').innerText()
    expect(first.trim().length).toBeGreaterThan(0)
    await expect(host.page.locator('.progress .count')).toContainText('/ 10')

    // a second device joins and receives that same real library over the wire
    await guestJoin(guest.page, code)
    await waitForChoosing(guest.page)
    await expect(guest.page.locator('.progress .count')).toContainText('/ 10')
    await expect(guest.page.locator('.tile.top .tile-title')).toHaveText(first)
    await openRoomTab(guest.page)
    await expectPlayer(guest.page, 'Hosty')

    // posters stream from the host's server to the guest over the data channel
    await openSwipeTab(guest.page)
    await expect(guest.page.locator('.tile.top img').first()).toBeVisible({ timeout: 90_000 })

    // a real match on real metadata: both work through the whole list and
    // agree on exactly one title, so the session ends on it outright
    await openSwipeTab(host.page)
    await Promise.all([
      swipeAll(host.page, (t) => t === first),
      swipeAll(guest.page, (t) => t === first),
    ])
    for (const page of [host.page, guest.page]) {
      await expect(page.getByText("Tonight you're watching")).toBeVisible({ timeout: 120_000 })
      await expect(page.locator('.winner-title')).toHaveText(first)
    }
  })

  test('the saved library survives a reload and needs no password', async ({
    browser,
    baseURL,
  }) => {
    test.skip(!(await serverUp()), 'live Jellyfin not reachable (needs the LAN + .env)')

    const host = await newPeer(browser, baseURL!, 'Hosty', null)
    await host.page.getByRole('button', { name: 'Create room' }).click()
    await host.page.locator('#srv').fill(URL_)
    await host.page.locator('#usr').fill(USER)
    await host.page.locator('#pwd').fill(PASS)
    await host.page.getByRole('button', { name: /Connect library/ }).click()
    await expect(host.page.getByText('Step 2 of 2')).toBeVisible({ timeout: 60_000 })

    await host.page.reload()
    await host.page.getByRole('button', { name: 'Create room' }).click()
    await expect(host.page.getByText(new RegExp(`Welcome back, ${USER}`))).toBeVisible()
    await host.page.getByRole('button', { name: 'Use saved' }).click()

    // the stored token alone is enough to read the library again
    await expect(host.page.getByText(/\d+ unwatched movies?/)).toBeVisible({ timeout: 60_000 })
  })
})
