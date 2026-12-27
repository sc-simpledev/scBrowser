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
