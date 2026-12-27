import { expect, test } from '@playwright/test'
import { activeTab, go, launch, type Harness } from './app'

let h: Harness
test.beforeAll(async () => {
  h = await launch()
})
test.afterAll(async () => {
  await h.close()
})

test('tabs that stand for scTerra itself wear its logo, and its other pages their own icons', async () => {
  // The first is a new tab. sc://markup has no icon of its own.
  for (const address of ['sc://newtab', 'sc://markup']) {
    await go(h, address)
    await expect(activeTab(h).locator('svg[data-logo="small"]')).toBeVisible()
  }
  await go(h, 'sc://history')
  await expect(activeTab(h).locator('svg[data-icon="history"]')).toBeVisible()
  await expect(activeTab(h).locator('svg[data-logo]')).toHaveCount(0)
})

test('its pages have the logo and name over their sidebar, and the logo alone once it folds', async () => {
  await go(h, 'sc://history')
  const page = await h.page('sc://history')
  const nav = page.getByRole('navigation', { name: 'Browser pages' })
  const name = nav.getByText('scTerra', { exact: true })
  await expect(nav.locator('svg[data-logo="mark"]')).toBeVisible()
  expect((await name.boundingBox())!.width).toBeGreaterThan(40)

  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(690, 800))
  await expect.poll(async () => (await name.boundingBox())!.width).toBeLessThanOrEqual(1)
  // In the middle of the column of icons, all of it, with the way to Settings under it.
  const [column, mark, settings] = await Promise.all([nav, nav.locator('svg[data-logo="mark"]'), nav.getByRole('link', { name: 'Settings' })].map(async (part) => (await part.boundingBox())!))
  expect(mark!.width).toBeGreaterThanOrEqual(24)
  expect(Math.abs(mark!.x + mark!.width / 2 - (settings!.x + settings!.width / 2))).toBeLessThanOrEqual(1)
  expect(mark!.x + mark!.width).toBeLessThanOrEqual(column!.x + column!.width)
  expect(settings!.y).toBeGreaterThanOrEqual(mark!.y + mark!.height + 6)
})

test('About opens with the logo and which version this is', async () => {
  await go(h, 'sc://settings/#about')
  const page = await h.page('sc://settings')
  await expect(page.getByRole('img', { name: 'scTerra' })).toBeVisible()
  await expect(page.getByText(/^Version \d+\.\d+\.\d+/).first()).toBeVisible()
  // Searching settings finds the version still, and doesn't show the logo for anything else.
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('chromium')
  await expect(page.getByText(/^Chromium \d/)).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('downloads')
  await expect(page.getByRole('img', { name: 'scTerra' })).toHaveCount(0)
})
