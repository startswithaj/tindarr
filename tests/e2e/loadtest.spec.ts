import { test, expect } from '@playwright/test'

// Regression: a snapshot written before the titles rename must not crash the app.
test('legacy snapshot loads without crashing', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext()
  await ctx.addInitScript(() => {
    localStorage.setItem('flickflix:session', JSON.stringify({
      savedAt: Date.now(), code: 'AB23', role: 'guest', name: 'Old', kind: 'Movies',
      deck: [{ id: 'm1', title: 'Old Movie', year: '2001', runtimeMins: 90, rating: 7, official: null, genres: [], overview: '', kind: 'Movie' }],
      myLog: [{ itemId: 'm1', yes: true, index: 0 }],
      phase: { stage: 'swiping', roundN: 0, pool: [], matches: [], locked: false, seq: 1 },
    }))
  })
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(baseURL!)
  await expect(page.getByRole('button', { name: 'Create room' })).toBeVisible()
  await expect(page.getByText(/Resume session AB23/)).toBeVisible()
  expect(errors).toEqual([])
})
