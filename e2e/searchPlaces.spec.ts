import { expect, test } from '@playwright/test'
import { activeTab, go, launch, omnibox, serveSite, setSetting, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site

test.beforeEach(async () => {
  site = await serveSite({ '/find': titled('Found it'), '/other': titled('Other page') })
  h = await launch()
  await setSetting(h, { httpsOnly: false, searchSuggestions: false, searchKeywords: [{ keyword: 'lib', name: 'Library', template: site.url('/find#%s') }] })
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.close()
})

/** Picks a place under the address bar's magnifying glass. */
async function search(name: string) {
  await h.chrome.getByRole('button', { name: 'Search with something else' }).click()
  await (await h.overlay()).getByRole('menuitemradio', { name }).click()
}

test("the address bar's magnifying glass sends one search somewhere else", async () => {
  await omnibox(h).click()
  await omnibox(h).fill('tide tables')
  await search('Library')
  await expect(h.chrome.getByText('Library', { exact: true })).toBeVisible()
  // What was typed stays, with the keys back in the box.
  await expect(omnibox(h)).toHaveValue('tide tables')
  await expect(omnibox(h)).toBeFocused()
  await omnibox(h).press('Enter')
  await expect(activeTab(h)).toContainText('Found it')
  expect((await h.page('/find')).url()).toContain('#tide%20tables')
  await expect(h.chrome.getByText('Library', { exact: true })).toHaveCount(0)

  // Only that search went there. Even an address is a search while a place is picked, and Backspace takes it back.
  await omnibox(h).click()
  await omnibox(h).fill('x')
  await search('Library')
  await omnibox(h).fill('example.com')
  await omnibox(h).press('Enter')
  await expect.poll(async () => (await h.page('/find')).url()).toContain('#example.com')
  await omnibox(h).click()
  await omnibox(h).fill('x')
  await search('Library')
  await omnibox(h).fill('')
  await omnibox(h).press('Backspace')
  await expect(h.chrome.getByText('Library', { exact: true })).toHaveCount(0)
  await go(h, site.url('/other'))
  await expect(activeTab(h)).toContainText('Other page')
})

test('a pick with nothing typed goes once the page has the keys, and never takes another tab’s words with it', async () => {
  await go(h, site.url('/other'))
  await expect(activeTab(h)).toContainText('Other page')
  const address = await omnibox(h).inputValue()
  await omnibox(h).fill('x')
  await search('Library')
  await omnibox(h).fill('')
  // What a click on the page does to the box: the keys go, though it's still the one that would have them.
  await omnibox(h).dispatchEvent('focusout')
  await expect(h.chrome.getByText('Library', { exact: true })).toHaveCount(0)
  await expect(omnibox(h)).toHaveValue(address)
  await omnibox(h).blur()

  // A menu has the keys only for a moment, as when pasting into the box.
  await omnibox(h).fill('x')
  await search('Library')
  await omnibox(h).fill('')
  await omnibox(h).click({ button: 'right' })
  await (await h.overlay()).getByRole('menuitem', { name: 'Select all' }).waitFor()
  await omnibox(h).dispatchEvent('focusout')
  await h.chrome.waitForTimeout(600)
  await expect(h.chrome.getByText('Library', { exact: true })).toBeVisible()
  await (await h.overlay()).keyboard.press('Escape')
  await omnibox(h).blur()

  await omnibox(h).fill('half a thought')
  await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url('/find'))
  await expect(activeTab(h)).toContainText('Found it')
  await omnibox(h).fill('x')
  await search('Library')
  await omnibox(h).fill('')
  await h.chrome.getByRole('tab', { name: /Other page/ }).click()
  await h.chrome.waitForTimeout(600)
  await expect(omnibox(h)).toHaveValue('half a thought')
  await expect(h.chrome.getByText('Library', { exact: true })).toBeVisible()
})

test('with a place picked everything typed is a search there, and its name leaves room to type', async () => {
  const name = 'A long name for the library that somebody typed in Settings'
  await setSetting(h, { searchKeywords: [{ keyword: 'lib', name, template: site.url('/find#%s') }] })
  await omnibox(h).click()
  await omnibox(h).fill('x')
  await search(name)
  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(700, 700))
  await expect.poll(async () => (await omnibox(h).boundingBox())!.width).toBeGreaterThan(100)
  await omnibox(h).fill('@bookmarks cats')
  await expect(h.chrome.getByText('Bookmarks', { exact: true })).toHaveCount(0)
  await omnibox(h).press('Enter')
  await expect.poll(async () => (await h.page('/find')).url()).toContain('#%40bookmarks%20cats')
})

test('Paste and search goes to the place picked, and leaves the page’s address in the bar', async () => {
  await h.app.evaluate(({ clipboard }) => clipboard.writeText('tide tables'))
  await omnibox(h).click()
  await omnibox(h).fill('x')
  await search('Library')
  await omnibox(h).click({ button: 'right' })
  await (await h.overlay()).getByRole('menuitem', { name: 'Paste and search' }).click()
  await expect.poll(async () => (await h.page('/find')).url()).toContain('#tide%20tables')
  await expect(omnibox(h)).toHaveValue(/find#tide%20tables$/)
  await expect(h.chrome.getByText('Library', { exact: true })).toHaveCount(0)
  // Without one, a pasted address opens as it always did.
  await h.app.evaluate(({ clipboard }, url) => clipboard.writeText(url), site.url('/other'))
  await omnibox(h).fill('half a thought')
  await omnibox(h).click({ button: 'right' })
  await (await h.overlay()).getByRole('menuitem', { name: 'Paste and go' }).click()
  await expect(activeTab(h)).toContainText('Other page')
  await expect(omnibox(h)).toHaveValue(/other$/)
})

test("the new tab's magnifying glass does the same", async () => {
  const page = await h.page('sc://newtab')
  const box = page.getByRole('combobox', { name: 'Search or enter an address' })
  await box.fill('tide tables')
  await page.getByRole('button', { name: 'Search with something else' }).click()
  const menu = page.getByRole('menu', { name: 'Search this time with' })
  await expect(menu.getByRole('menuitemradio', { name: 'Google' })).toHaveAttribute('aria-checked', 'true')
  await menu.getByRole('menuitemradio', { name: 'Library' }).click()
  await expect(menu).toHaveCount(0)
  await expect(box).toBeFocused()
  await expect(box).toHaveValue('tide tables')
  await expect(page.getByRole('option', { name: /tide tables/ })).toContainText('Search Library')

  // Backspace in an empty box takes it back.
  await box.fill('')
  await expect(box).toHaveAttribute('placeholder', 'Search Library')
  await box.press('Backspace')
  await expect(box).toHaveAttribute('placeholder', 'Search or enter an address')

  await page.getByRole('button', { name: 'Search with something else' }).click()
  await menu.getByRole('menuitemradio', { name: 'Library' }).click()
  await box.fill('example.com')
  await box.press('Enter')
  await expect(activeTab(h)).toContainText('Found it')
  expect((await h.page('/find')).url()).toContain('#example.com')
})
