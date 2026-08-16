import { test, expect } from '@playwright/test'

test('branding: the Tindarr mark renders in the header and icons/manifest are wired', async ({
  page,
  baseURL,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(baseURL!)

  // header logo is the brand mark, and it actually loaded
  const mark = page.locator('header .mark')
  await expect(mark).toBeVisible()
  const loaded = await mark.evaluate((el) => {
    const img = el as HTMLImageElement
    return img.complete && img.naturalWidth > 0
  })
  expect(loaded).toBe(true)
  // small SVGs are inlined as a data URI by the bundler, so accept either form
  const src = (await mark.getAttribute('src')) ?? ''
  expect(src.startsWith('data:image/svg+xml') || /tindarr-mark.*\.svg/.test(src)).toBe(true)

  // wordmark, split for the gradient: Tin + darr
  const brand = page.locator('header .brand')
  await expect(brand).toHaveText('Tindarr')
  await expect(brand.locator('span')).toHaveText('darr')

  // the old name is gone from the chrome and the document title
  await expect(page.locator('header')).not.toContainText(/flickflix/i)
  await expect(page).toHaveTitle('Tindarr')

  // icon + manifest links present and fetchable
  const hrefs = await page.locator('link[rel*="icon"], link[rel="manifest"]').evaluateAll((ls) =>
    ls.map((l) => (l as HTMLLinkElement).href),
  )
  expect(hrefs.some((h) => h.endsWith('.svg'))).toBe(true)
  expect(hrefs.some((h) => h.endsWith('site.webmanifest'))).toBe(true)
  for (const href of hrefs) {
    const res = await page.request.get(href)
    expect(res.status(), href).toBe(200)
  }

  const manifest = await (await page.request.get(new URL('./site.webmanifest', baseURL).href)).json()
  expect(manifest.name).toBe('Tindarr')
  expect(manifest.short_name).toBe('Tindarr')
  expect(manifest.theme_color).toBe('#0d1420')
  expect(manifest.icons.some((i: { sizes: string }) => i.sizes === '512x512')).toBe(true)
  // every icon the manifest advertises must actually exist
  for (const icon of manifest.icons as { src: string }[]) {
    const res = await page.request.get(new URL(icon.src, baseURL).href)
    expect(res.status(), icon.src).toBe(200)
  }

  // official tagline, verbatim and unchanged by the rename
  await expect(page.getByText('Swipe. Match. Watch.', { exact: true })).toBeVisible()

  expect(errors).toEqual([])
})
