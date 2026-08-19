import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import {
  mockJellyfin,
  MOCK_SERVER,
  MOCK_USER,
  MOCK_PASSWORD,
  MOCK_API_KEY,
  movieFixtures,
  nextUpFixtures,
  newShowFixtures,
  type MockOptions,
} from '../fixtures/jellyfin'

export const RELAY_URL = `http://localhost:${process.env.RELAY_PORT ?? 5198}`

// NOTE: the relay's /delay endpoint is deliberately NOT wrapped here any more.
// Mutating the shared relay's latency from inside a test forced the whole
// suite to run serially; the slow-signaling regression uses its own pre-delayed
// relay + server pair instead (SLOW_PORT in playwright.config.ts).

export interface Peer {
  ctx: BrowserContext
  page: Page
}

export async function newPeer(
  browser: Browser,
  baseURL: string,
  name: string,
  mock: MockOptions | null = {},
): Promise<Peer> {
  const ctx = await browser.newContext()
  await ctx.addInitScript((n: string) => localStorage.setItem('flickflix:name', n), name)
  // the first-run explainer is covered by its own test; skip it elsewhere
  await ctx.addInitScript(() => localStorage.setItem('flickflix:introSeen', '1'))
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`[${name}] PAGEERROR`, e.message))
  if (mock) await mockJellyfin(page, mock)
  await page.goto(baseURL)
  return { ctx, page }
}

/** Host: sign in to the mock server, open a room, start choosing. Returns the code. */
export async function hostOpenRoom(
  page: Page,
  opts: {
    kind?: 'Movies' | 'TV'
    /** TV only: next episodes of started shows, or shows nobody has begun */
    tv?: 'continue' | 'new'
    size?: 'Newest 10' | 'Newest 20' | 'Newest 50' | 'All'
  } = {},
): Promise<string> {
  await page.getByRole('button', { name: 'Create room' }).click()
  await page.locator('#srv').fill(MOCK_SERVER)
  await page.locator('#usr').fill(MOCK_USER)
  await page.locator('#pwd').fill(MOCK_PASSWORD)
  await page.getByRole('button', { name: /Connect library/ }).click()
  if (opts.kind === 'TV') {
    await page.locator('.kindopt', { hasText: 'TV' }).click()
    // picking TV reveals a second chooser: "Continue watching" or "New"
    const mode = opts.tv === 'new' ? 'New' : 'Continue watching'
    await page.locator('.kindopt', { hasText: mode }).click()
  }
  if (opts.size) await page.getByRole('button', { name: opts.size, exact: true }).click()
  await page.getByRole('button', { name: /Open the room/ }).click()
  // Opening the room IS the start, but the host lands on the Room screen
  // first (code + share) and taps through to choosing themselves.
  await expect(page.locator('.code')).toBeVisible({ timeout: 60_000 })
  const code = (await page.locator('.code').innerText()).replace(/\s/g, '')
  expect(code).toMatch(/^[A-Z2-9]{4}$/)
  // left on the Room tab, where the code, share and the player list live;
  // tests that need to swipe call openSwipeTab()
  return code
}

/**
 * A syntactically valid code for a room that does not exist.
 *
 * Random per call, and that matters: tests run in parallel against one relay,
 * and when two of them joined the same hard-coded dead code they discovered
 * *each other* in it. The app then correctly reported "found the room, but the
 * host isn't responding" instead of "that code isn't active", and both tests
 * failed for a reason that could never happen to a real user.
 */
export function deadCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
}

export async function guestJoin(page: Page, code: string) {
  await page.locator('#joincode').fill(code)
  await page.getByRole('button', { name: /^Join/ }).click()
}

/** Wait until this peer is actually choosing titles. */
export async function waitForChoosing(page: Page, timeout = 90_000) {
  await expect(page.locator('.tile.top')).toBeVisible({ timeout })
}

/**
 * Switch to the Room tab, where the code and the player list live.
 * An arriving phase message can move the screen out from under the click, so
 * this retries until the room panel actually sticks.
 */
export async function openRoomTab(page: Page) {
  const tab = page.locator('.navitem', { hasText: 'Room' })
  const code = page.locator('.code')
  for (let attempt = 0; attempt < 10; attempt++) {
    await tab.click({ trial: false }).catch(() => {})
    if (await code.isVisible().catch(() => false)) return
    await page.waitForTimeout(500)
  }
  await expect(code).toBeVisible()
}

/** Wait until this page's room list shows the given player name. */
export async function expectPlayer(page: Page, name: string, timeout = 90_000) {
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible({ timeout })
}

/** Switch to the results screen, where matches and rounds live. */
export async function openResultsTab(page: Page) {
  await page.locator('.navitem', { hasText: 'Results' }).click()
  await expect(page.locator('.navitem.on', { hasText: 'Results' })).toBeVisible()
}

/** Switch to the choosing screen. */
export async function openSwipeTab(page: Page) {
  await page.locator('.navitem', { hasText: 'Swipe' }).click()
  await expect(page.locator('.tile.top')).toBeVisible()
}

/** Dismiss the first-run format explainer if it is showing. */
export async function dismissIntro(page: Page) {
  const gotIt = page.getByRole('button', { name: 'Got it' })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
}

/** Skip the explainer for good, before the app loads. */
export async function skipIntro(ctx: BrowserContext) {
  await ctx.addInitScript(() => localStorage.setItem('flickflix:introSeen', '1'))
}

/** The current top title, or null once the tile is gone. Never blocks long. */
async function topTitle(title: Locator): Promise<string | null> {
  return await title.textContent({ timeout: 750 }).catch(() => null)
}

/**
 * Swipe every title using the yes/no buttons.
 * Tiles animate out, so clicks are forced and each one is confirmed by the
 * progress counter ticking up rather than by a sleep.
 */
export async function swipeAll(page: Page, yesFor: (title: string) => boolean) {
  for (let guard = 0; guard < 500; guard++) {
    const text = await topTitle(page.locator('.tile.top .tile-title').first())
    if (text === null) break // nothing left to choose
    await swipeOne(page, yesFor(text))
  }
}

/**
 * Answer the current top title and wait for it to actually go away.
 * Returns the title that was answered, or null if there was nothing to answer.
 * Used on its own by the elimination rounds, which stop part-way through.
 */
export async function swipeOne(page: Page, yes: boolean): Promise<string | null> {
  const title = page.locator('.tile.top .tile-title').first()
  // Short, explicit timeout: once the last title is answered the tile is gone
  // for good, and the suite-wide 45s expect timeout would otherwise make every
  // "is it gone yet?" read block for most of the test budget.
  const text = await topTitle(title)
  if (text === null) return null

  const button = page
    .getByRole('button', { name: yes ? "Yes, I'd watch this" : 'No thanks' })
    .first()

  // A click that lands mid-animation is ignored, so each one is confirmed by
  // the top title actually changing (or the screen moving on once the last
  // title is answered), and re-clicked if it was swallowed.
  const current = async () => (await topTitle(title)) ?? 'gone'
  for (let attempt = 0; attempt < 4; attempt++) {
    await button.click({ force: true, noWaitAfter: true }).catch(() => {})
    try {
      await expect.poll(current, { timeout: 6_000 }).not.toBe(text)
      return text
    } catch {
      // swallowed — try again
    }
  }
  throw new Error(`swipe stuck on "${text}"`)
}

/** How many titles this page has swiped, from the progress counter. */
export async function swipedCount(page: Page): Promise<number> {
  const txt = await page.locator('.progress .count').innerText()
  return Number(txt.split('/')[0].trim())
}

export {
  mockJellyfin,
  MOCK_SERVER,
  MOCK_USER,
  MOCK_PASSWORD,
  MOCK_API_KEY,
  movieFixtures,
  nextUpFixtures,
  newShowFixtures,
}
