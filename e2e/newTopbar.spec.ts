import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { activeTab, go, launch, newProfile, omnibox, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** The new topbar, the new sidebar's counterpart for tabs across the top (sc://flags, 1.2.3). */

let h: Harness
let site: Site | undefined

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  site = undefined
})

const PAGES = ['Alpha', 'Beta', 'Gamma']
async function open(flags = ['new-topbar'], settings: Record<string, unknown> = { tabLayout: 'horizontal' }) {
  const profile = newProfile()
  writeFileSync(join(profile, 'flags.json'), JSON.stringify(flags))
  h = await launch(profile)
  site = await serveSite(Object.fromEntries(PAGES.map((name) => [`/${name.toLowerCase()}`, titled(name, '<p>Words to read.</p>'.repeat(40))])))
  await setSetting(h, settings)
}
interface Shown {
  id: number
  title: string
  pinned: boolean
  group: string | null
}
const state = () => h.app.evaluate(() => (globalThis as any).scbTabs.snapshot() as { activeId: number; tabs: Shown[] })
/** Opens the pages and closes the new tab scTerra started with. */
async function pages() {
  const [first] = (await state()).tabs
  const ids: Record<string, number> = {}
  for (const name of PAGES) {
    ids[name] = await h.app.evaluate((_, url) => (globalThis as any).scbTabs.create(url) as number, site!.url(`/${name.toLowerCase()}`))
    await expect(activeTab(h)).toContainText(name)
  }
  await h.app.evaluate((_, id) => (globalThis as any).scbTabs.close(id), first!.id)
  await expect.poll(async () => (await state()).tabs.length).toBe(PAGES.length)
  return ids
}
const bar = () => h.chrome.getByTestId('new-topbar')
const tab = (name: string) => bar().getByRole('tab', { name: new RegExp(name) })
const list = (name: string) => bar().getByRole('toolbar', { name: 'Lists' }).getByRole('button', { name })
const popup = async () => (await h.overlay()).getByTestId('lists-popup')
/** Whether the overlay is there to take clicks. */
const covered = () => h.app.evaluate(({ BaseWindow }) => (BaseWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).getVisible())

async function drag(from: Locator, to: () => Locator) {
  await h.chrome.waitForTimeout(400)
  await from.hover()
  await h.chrome.mouse.down()
  const start = (await from.boundingBox())!
  await h.chrome.mouse.move(start.x + 30, start.y + 20, { steps: 4 })
  const target = to()
  await expect(target).toBeVisible()
  const box = (await target.boundingBox())!
  await h.chrome.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
  await h.chrome.mouse.up()
  await expect.poll(() => h.app.evaluate(() => (globalThis as any).scbTabs.resizing)).toBe(false)
  await expect(h.chrome.getByTestId('pin-drop')).toHaveCount(0)
}

test('one of the new sidebar and topbar is on at a time, and neither needs a restart', async () => {
  await open([], { tabLayout: 'vertical' })
  await go(h, 'sc://flags')
  const flags = await h.page('sc://flags')
  const sidebar = flags.getByRole('switch', { name: 'New sidebar' })
  const topbar = flags.getByRole('switch', { name: 'New topbar' })
  await topbar.click()
  await expect(bar()).toBeVisible()
  await expect(h.chrome.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0)
  await sidebar.click()
  await expect(topbar).toHaveAttribute('aria-checked', 'false')
  await expect(bar()).toHaveCount(0)
  await expect(h.chrome.getByTestId('new-sidebar')).toBeVisible()
  // Back where the tabs were before either.
  await sidebar.click()
  await expect(h.chrome.getByTestId('new-sidebar')).toHaveCount(0)
  await expect(h.chrome.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
  await expect(flags.getByRole('button', { name: 'Restart now' })).toHaveCount(0)
  await topbar.click()
  await topbar.click()
  await expect(h.chrome.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
})

test('groups sit on cards that fold and keep their open tab', async () => {
  await open()
  const ids = await pages()
  await h.app.evaluate((_, { a, b }) => (globalThis as any).scbTabs.setGroup([a, b], 'Essay'), { a: ids.Alpha!, b: ids.Beta! })
  const card = bar().locator('[data-group-card="Essay"]')
  await expect(card.getByRole('tab')).toHaveCount(2)
  await tab('Beta').click()
  await card.getByRole('button', { name: 'Essay group, 2 tabs' }).click()
  await expect(card.getByRole('tab')).toHaveText([/Beta/])
  await expect(tab('Gamma')).toBeVisible()
  await bar().getByRole('button', { name: 'New tab' }).click()
  await expect.poll(async () => (await state()).tabs.map(({ group }) => group)).toEqual(['Essay', 'Essay', null, null])
})

test('a dragged tab can be pinned, saved for later and bookmarked', async () => {
  await open()
  await pages()
  await drag(tab('Beta'), () => h.chrome.getByTestId('pin-drop'))
  await expect.poll(async () => (await state()).tabs.map((one) => [one.title, one.pinned])).toEqual([['Beta', true], ['Alpha', false], ['Gamma', false]])
  await drag(tab('Gamma'), () => bar().getByTestId('pinned-tiles'))
  await expect(bar().getByTestId('pinned-tiles').getByRole('tab')).toHaveCount(2)
  await drag(tab('Alpha'), () => list('Reading list'))
  await expect.poll(() => h.chrome.evaluate(async () => (await window.scb.invoke('reading:list')).map(({ title }) => title))).toEqual(['Alpha'])
  await drag(tab('Alpha'), () => list('Bookmarks'))
  await expect.poll(() => h.chrome.evaluate(async () => (await window.scb.invoke('bookmarks:list')).map(({ title }) => title))).toEqual(['Alpha'])
})

test('its lists open over the page, follow what happens and close when left', async () => {
  await open()
  await pages()
  await list('History').click()
  const box = await popup()
  await expect(box.getByRole('region', { name: 'History' })).toBeVisible()
  await expect(list('History')).toHaveAttribute('aria-pressed', 'true')
  // The page hasn't moved for it.
  await expect(box.getByRole('button', { name: /Alpha/ })).toBeVisible()
  await box.getByRole('searchbox', { name: 'Find in history' }).fill('beta')
  await expect(box.getByRole('button', { name: /Alpha/ })).toHaveCount(0)
  // Another button swaps the list, and the same one closes it.
  await list('Bookmarks').click()
  await expect(box.getByRole('region', { name: 'Bookmarks' })).toBeVisible()
  await h.chrome.evaluate((url) => window.scb.invoke('bookmarks:toggle', url, 'Alpha saved'), site!.url('/alpha'))
  await expect(box.getByRole('button', { name: 'Alpha saved' })).toBeVisible()
  await list('Bookmarks').click()
  await expect(box).toHaveCount(0)
  await expect(list('Bookmarks')).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(covered).toBe(false)
  // Escape gives the page the keys again.
  await list('Today').click()
  await expect(box.getByRole('region', { name: 'Today' })).toBeVisible()
  await (await h.overlay()).keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  // Picking something goes there, and the list has done its job.
  await list('Bookmarks').click()
  await box.getByRole('button', { name: 'Alpha saved' }).click()
  await expect(activeTab(h)).toContainText('Alpha')
  await expect(box).toHaveCount(0)
})

test('a list only covers as much of the page as it needs, and goes as the window changes', async () => {
  await open()
  await pages()
  await list('Chats').click()
  const box = await popup()
  await expect(box.getByText('New chat')).toBeVisible()
  const bounds = () => h.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.contentView.children.at(-1)!.getBounds())
  await expect.poll(async () => (await bounds()).height).toBeLessThan(260)
  await h.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setContentSize(1100, 700))
  await expect(box).toHaveCount(0)
  // In a narrow window the tabs get the room; the More menu has the same places.
  await h.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setContentSize(700, 700))
  await expect(bar().getByRole('toolbar', { name: 'Lists' })).toHaveCount(0)
  await expect(omnibox(h)).toBeVisible()
})
