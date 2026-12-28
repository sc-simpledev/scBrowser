import { expect, test, type Page } from '@playwright/test'
import { LOOK_PRESETS } from '../packages/shared/src/design'
import { NEW_TAB_WIDGETS } from '../packages/shared/src/newtab'
import { go, launch, setSetting, type Harness } from './app'

/** A new tab in the layouts from sc://design, with nothing much on it and with everything, and its words over whatever is behind them. */
let h: Harness
test.beforeEach(async () => {
  h = await launch()
  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1300, 860))
})
test.afterEach(async () => {
  await h.close().catch(() => undefined)
})

const look = (id: string, more: object = {}) => setSetting(h, { ...LOOK_PRESETS.find((one) => one.id === id)!.look, ...more })
async function newTab(widgets: string[], more: object = {}): Promise<Page> {
  const { newTab } = (await h.chrome.evaluate(() => window.scb.invoke('settings:get'))) as { newTab: object }
  await setSetting(h, { newTab: { ...newTab, widgets: widgets.map((id) => ({ id, size: 'full' })), ...more } })
  await go(h, 'sc://newtab/')
  const page = await h.page('sc://newtab')
  await page.getByRole('button', { name: 'Customise' }).waitFor()
  return page
}
const box = async (page: Page, name: string) => (await page.getByRole('region', { name, exact: true }).first().boundingBox())!
const search = async (page: Page) => (await page.locator('form:has(#newtab-search)').boundingBox())!
const width = (page: Page) => page.evaluate(() => document.documentElement.clientWidth)
const bookmark = () =>
  h.app.evaluate(() => {
    const { bookmarks } = (globalThis as unknown as { scbCore: { services: { bookmarks: { importMany(items: object[]): void } } } }).scbCore.services
    bookmarks.importMany([{ title: 'One', url: 'https://one.example/' }])
  })

test('split keeps the search box in sight beside any number of widgets, and in the middle with nothing beside it', async () => {
  await setSetting(h, { newTabLayout: 'split' })
  let page = await newTab(NEW_TAB_WIDGETS.map(({ id }) => id))
  const at = await search(page)
  expect(at.y + at.height).toBeLessThan(await page.evaluate(() => innerHeight))
  page = await newTab(['greeting', 'search'])
  const alone = await search(page)
  expect(Math.abs(alone.x + alone.width / 2 - (await width(page)) / 2)).toBeLessThan(12)
})

test('a dashboard of one or two cards leaves no gap at one side', async () => {
  await bookmark()
  await setSetting(h, { newTabLayout: 'dashboard' })
  const page = await newTab(['search', 'bookmarks', 'notes'])
  const [one, two] = [await box(page, 'Bookmarks'), await box(page, 'Notes')]
  const [left, right] = [Math.min(one.x, two.x), Math.max(one.x + one.width, two.x + two.width)]
  expect(Math.abs(left - ((await width(page)) - right))).toBeLessThan(12)
})

test('a new tab has one heading whatever is on it', async () => {
  for (const widgets of [['search'], ['logo', 'search'], ['logo', 'greeting', 'search'], ['greeting']]) {
    const page = await newTab(widgets)
    await expect(page.getByRole('heading', { level: 1 }), widgets.join()).toHaveCount(1)
  }
})

test('buttons that stand over the widgets can be read there in the looks whose buttons are only lines', async () => {
  await look('paper')
  const page = await newTab(['search', 'shortcuts', 'bookmarks'])
  const fill = await page.getByRole('button', { name: 'Customise' }).evaluate((button) => {
    const pen = new OffscreenCanvas(1, 1).getContext('2d')!
    pen.fillStyle = getComputedStyle(button).backgroundColor
    pen.fillRect(0, 0, 1, 1)
    return pen.getImageData(0, 0, 1, 1).data[3]
  })
  expect(fill).toBe(255)
})

test('quiet words on glass read over any colour of the person’s', async () => {
  await bookmark()
  for (const theme of ['light', 'dark'])
    for (const color of ['#000000', '#ffffff', '#808080', '#ff0000', '#0011ff', '#00ff66']) {
      await look('glass', { theme })
      const page = await newTab(['search', 'bookmarks'], { background: 'color', color })
      const ratio = await page.getByRole('region', { name: 'Bookmarks' }).evaluate((card, under) => {
        const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
        const shade = (...colours: string[]) => {
          for (const colour of colours) {
            pen.fillStyle = colour
            pen.fillRect(0, 0, 1, 1)
          }
          const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((part) => part / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
        }
        const quiet = document.createElement('i')
        quiet.style.color = 'var(--sc-ink-2)'
        card.append(quiet)
        const [low, high] = [shade(getComputedStyle(quiet).color), shade(under, getComputedStyle(card).backgroundColor)].sort((a, b) => a - b)
        quiet.remove()
        return (high! + 0.05) / (low! + 0.05)
      }, color)
      expect.soft(ratio, `${theme} ${color}`).toBeGreaterThanOrEqual(4.5)
    }
})
