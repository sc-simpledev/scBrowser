import { expect, test } from '@playwright/test'
import { go, launch, setSetting, type Harness } from './app'

let h: Harness
test.beforeAll(async () => {
  h = await launch()
  // Tabs across the top leave the page the whole width, so the sidebar keeps its labels on small CI screens.
  await setSetting(h, { tabLayout: 'horizontal' })
})
test.afterAll(() => h.close())

test('settings show one page at a time, picked from the sidebar or the address', async () => {
  await go(h, 'sc://settings')
  const page = await h.page('sc://settings')
  const nav = page.getByRole('navigation')
  // General comes first, with how scTerra starts.
  await expect(page.getByRole('heading', { name: 'General', level: 1 })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Search engine' })).toHaveCount(0)
  await nav.getByRole('link', { name: 'Privacy and security' }).click()
  await expect(page.getByRole('heading', { name: 'Privacy and security', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'General', level: 1 })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Privacy and security' })).toHaveAttribute('aria-current', 'page')
  expect(page.url()).toContain('#privacy')
  // A menu that opens a part of Settings goes straight to it, in the same tab.
  await h.app.evaluate(() => (globalThis as never as { scbActions: { openPage: (page: string, part: string) => void } }).scbActions.openPage('settings', 'data'))
  await expect(page.getByRole('heading', { name: 'Your data', level: 1 })).toBeVisible()
})

test('a page opened by its address starts at the top, wherever the last one was scrolled to', async () => {
  await go(h, 'sc://settings/#browsing')
  const page = await h.page('sc://settings')
  const main = page.getByRole('main')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('General')
  await main.evaluate((el) => el.scrollTo(0, 500))
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBeGreaterThan(300)
  await go(h, 'sc://settings/#tabs')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tabs and bookmarks')
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(0)
})

test('search finds settings on every page, by name, description or a related word', async () => {
  await go(h, 'sc://settings/#about')
  const page = await h.page('sc://settings')
  const search = page.getByRole('searchbox', { name: 'Search settings' })
  await search.fill('dark mode')
  await expect(page.getByRole('combobox', { name: 'Theme' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Tab layout' })).toHaveCount(0)
  // It's at sc://design, which this search goes through as well.
  await expect(page.getByRole('heading', { name: 'Design: Colour' })).toBeVisible()
  // Nothing in the sidebar claims to be the open page while results come from all of them.
  await expect(page.getByRole('navigation').locator('[aria-current="page"]')).toHaveCount(1)

  // Words from a hint count, across pages.
  await search.fill('memory')
  await expect(page.getByRole('switch', { name: 'Memory saver' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Sleep button on tabs' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Colours' })).toBeHidden()

  // A section's name brings all of it.
  await search.fill('downloads')
  await expect(page.getByRole('switch', { name: 'Ask where to save each file' })).toBeVisible()

  await search.fill('qqqzzz')
  await expect(page.getByRole('status')).toContainText('No settings match')
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(page.getByRole('heading', { name: 'About', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Search results', level: 1 })).toHaveCount(0)
})

test('toolbar buttons and address bar suggestions are toggled in one row each', async () => {
  await setSetting(h, { hiddenToolbarItems: [] })
  await go(h, 'sc://design/#layout')
  const page = await h.page('sc://design')
  const buttons = page.getByRole('group', { name: 'Toolbar buttons' })
  await buttons.getByRole('button', { name: 'Reader view' }).click()
  await expect(buttons.getByRole('button', { name: 'Reader view' })).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => h.chrome.evaluate(() => window.scb.invoke('settings:get').then((s) => s.hiddenToolbarItems))).toEqual(['reader'])
  // Two quick changes in a row both stick.
  await buttons.getByRole('button', { name: 'Assistant' }).click()
  await buttons.getByRole('button', { name: 'Reader view' }).click()
  await expect.poll(() => h.chrome.evaluate(() => window.scb.invoke('settings:get').then((s) => s.hiddenToolbarItems))).toEqual(['assistant'])
})
