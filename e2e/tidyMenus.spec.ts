import { expect, test } from '@playwright/test'
import { WHATS_NEW } from '../packages/shared/src/updates'
import { go, launch, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** What 1.2.2 took out of the way: menus and boxes that showed what couldn't be used yet. */
let h: Harness
let site: Site | null = null
test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  site = null
})

interface Row {
  label?: string
  type?: string
  submenu?: Row[]
}
/** Every menu built from here on is kept instead of shown, as the system's own menus can't be read. */
const catchMenus = () =>
  h.app.evaluate(({ Menu }) => {
    Menu.buildFromTemplate = ((template: unknown) => {
      ;(globalThis as any).lastMenu = template
      return { popup: ({ callback }: { callback?: () => void } = {}) => callback?.() }
    }) as never
  })
const menu = async (open: () => Promise<unknown>) => {
  await h.app.evaluate(() => void ((globalThis as any).lastMenu = null))
  await open()
  await expect.poll(() => h.app.evaluate(() => Array.isArray((globalThis as any).lastMenu))).toBe(true)
  return (await h.app.evaluate(() => JSON.parse(JSON.stringify((globalThis as any).lastMenu)))) as Row[]
}
const words = (rows: Row[]) => rows.map((row) => row.label ?? '-')

test('the workspace box shows days and hours only while it switches by itself, and stays against its button', async () => {
  h = await launch()
  const add = h.chrome.getByRole('button', { name: 'New workspace' })
  await add.click()
  const overlay = await h.overlay()
  const box = overlay.getByRole('dialog', { name: 'New workspace' })
  await expect(box).toBeVisible()
  // Where it is in the window, from the part of the overlay that shows it.
  const place = () =>
    h.app.evaluate(({ BrowserWindow }) => {
      const views = BrowserWindow.getAllWindows()[0]!.contentView.children
      const { y, height } = views.at(-1)!.getBounds()
      return { height, foot: y + height }
    })
  const before = await place()
  await expect(box.getByRole('group', { name: 'Days' })).toHaveCount(0)
  await box.getByRole('textbox', { name: 'Workspace name' }).fill('Work')
  const hours = box.getByRole('switch', { name: 'Switch to this workspace on a schedule' })
  await hours.click()
  await expect(box.getByRole('button', { name: 'Monday' })).toBeVisible()
  await expect.poll(async () => (await place()).height).toBeGreaterThan(before.height + 80)
  expect((await place()).foot).toBe(before.foot)
  // Nothing hangs out of the box, and the name typed so far is still there.
  expect(await box.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true)
  await expect(box.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Work')
  await hours.click()
  await expect.poll(place).toEqual(before)
  await box.getByRole('button', { name: 'Create' }).click()
  // One with hours opens with them showing.
  await h.app.evaluate(() => {
    const core = (globalThis as any).scbCore
    core.storeWorkspaces(core.savedWorkspaces().map((w: { name: string }) => (w.name === 'Work' ? { ...w, schedule: { days: [1], from: '09:00', to: '17:00' } } : w)))
  })
  await h.chrome.getByRole('button', { name: 'Work', exact: true }).click({ button: 'right' })
  await expect(overlay.getByRole('dialog', { name: 'Edit workspace' }).getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true')
})

test('group, reply style and side panel site menus keep to what can be used', async () => {
  site = await serveSite({ '/': titled('One', 'one'), '/b': titled('Two', 'two') })
  h = await launch()
  await go(h, site.url('/'))
  await setSetting(h, { sidebarSites: [{ url: site.url('/'), title: 'One' }] })
  await catchMenus()

  const group = await menu(() => h.chrome.evaluate(() => void window.scb.invoke('tabs:group-menu', 'Research')))
  expect(words(group)).toEqual(['Rename group', 'Collapse group', 'Colour', '-', 'New tab in group', 'Ask about these tabs', 'Copy links', 'Snooze group', '-', 'Ungroup', 'Close group', 'Delete group'])

  const style = await menu(() => h.chrome.evaluate(() => void window.scb.invoke('ai:style-menu', 100, 100)))
  expect(style.filter((row) => row.label)).toHaveLength(6)
  expect(style.at(-1)).toMatchObject({ label: 'Thinking (Auto)' })
  expect(words(style.at(-1)!.submenu!)).toEqual(['Auto: quick, with no reasoning shown', 'Low', 'Medium', 'High', 'Extra high', 'Max'])
  await setSetting(h, { assistantEffort: 'high' })
  expect((await menu(() => h.chrome.evaluate(() => void window.scb.invoke('ai:style-menu', 100, 100)))).at(-1)).toMatchObject({ label: 'Thinking (High)' })

  const siteMenu = () => menu(() => h.chrome.evaluate((url) => void window.scb.invoke('sidebar-sites:menu', url, 10, 10), site!.url('/')))
  expect(words(await siteMenu())).toEqual(['Open as tab', 'Reload', '-', 'Remove from sidebar'])
  await setSetting(h, { sidebarSites: [{ url: site.url('/'), title: 'One' }, { url: site.url('/b'), title: 'Two' }] })
  expect(words(await siteMenu())).toEqual(['Open as tab', 'Reload', '-', 'Move up', 'Move down', '-', 'Remove from sidebar'])
})

test('What’s new leads with the first changes, and a search still finds the rest', async () => {
  h = await launch()
  await go(h, 'sc://settings/#about')
  const page = await h.page('sc://settings')
  const news = page.locator('#whats-new')
  const more = news.getByRole('button', { name: /^\d+ more changes in \d/ })
  const items = news.getByRole('listitem')
  const { length } = WHATS_NEW[0]!.items
  // A sixth shows with the first five, as hiding one saves nothing.
  const first = length > 6 ? 5 : length
  await expect(items).toHaveCount(first)
  await expect(more).toHaveCount(first < length ? 1 : 0)
  if (first < length) await more.click()
  await expect(more).toHaveCount(0)
  await expect(items).toHaveCount(length)
  const last = (await items.last().textContent())!.split(' ').slice(0, 6).join(' ')
  await page.reload()
  await expect(items).toHaveCount(first)
  await page.getByLabel('Search settings').fill(last)
  await expect(page.locator('#whats-new').getByText(last)).toBeVisible()
})

test('in a narrow window each page scrolls in one place', async () => {
  h = await launch()
  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(900, 620))
  for (const url of ['sc://settings', 'sc://bookmarks', 'sc://history']) {
    await go(h, `${url}/`)
    const page = await h.page(url)
    await expect(page.getByRole('navigation', { name: 'Browser pages' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(720)
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0)
  }
})
