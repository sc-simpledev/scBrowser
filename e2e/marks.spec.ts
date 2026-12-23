import { expect, test, type Page } from '@playwright/test'
import { go, launch, serveSite, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site
test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.close()
})

/**
 * The size of the largest patch of one yellow, as drawn: a mark can be registered and still never be
 * painted. Text smoothed for an LCD has yellowish edges too, but each only a few pixels of its own shade.
 */
async function yellow(page: Page): Promise<number> {
  const picture = (await page.screenshot()).toString('base64')
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
    const shades = new Map<number, number>()
    for (let i = 0; i < pixels.length; i += 4) {
      const [red, green, blue] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]
      if (red > 200 && green > 180 && red - blue > 40) shades.set((red << 16) | (green << 8) | blue, (shades.get((red << 16) | (green << 8) | blue) ?? 0) + 1)
    }
    return Math.max(0, ...shades.values())
  }, picture)
}

test('words a citation points at, and words highlighted earlier, are marked where they can be seen', async () => {
  site = await serveSite({ '/logbook': titled('Logbook', '<p>The old logbook ends mid-sentence in 1987.</p>') })
  h = await launch()
  await go(h, site.url('/logbook'))
  const page = await h.page(site.url('/logbook'))
  await page.waitForLoadState()
  expect(await yellow(page)).toBeLessThan(200)

  await h.app.evaluate((_, url) => {
    const { scbCore } = globalThis as unknown as { scbCore: { openSource(source: { tabId: null; url: string }, target: { quote: string; seconds: null }): void; browser(): { tabs: { active: { id: number } } } } }
    scbCore.openSource({ tabId: scbCore.browser().tabs.active.id as unknown as null, url }, { quote: 'ends mid-sentence in 1987', seconds: null })
  }, site.url('/logbook'))
  await expect.poll(() => yellow(page)).toBeGreaterThan(500)

  // A highlight is marked as it's made, and again when the page is next loaded.
  await page.reload()
  await expect.poll(() => yellow(page)).toBeLessThan(200)
  await h.app.evaluate(() => {
    const { scbTabs, scbActions } = globalThis as unknown as { scbTabs: { active: { id: number }; contentsFor(id: number): unknown }; scbActions: { highlight(contents: unknown, text: string): void } }
    scbActions.highlight(scbTabs.contentsFor(scbTabs.active.id), 'The old logbook')
  })
  await expect.poll(() => yellow(page)).toBeGreaterThan(500)
  await page.reload()
  await expect.poll(() => yellow(page)).toBeGreaterThan(500)
})
