import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { DEFAULT_NEW_TAB } from '../packages/shared/src/newtab'
import { activeTab, go, launch, omnibox, serveSite, setSetting, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site
let mock: AiMock

// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test.beforeEach(async () => {
  mock = await startAiMock()
  site = await serveSite({
    '/alpha': titled('Alpha page'),
    '/other': titled('Other page')
  })
  h = await launch()
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock.server.closeAllConnections()
  mock.server.close()
  site.server.close()
})

const newTab = () => h.page('sc://newtab')

/** Stands in for the system file picker, which tests can't drive. */
const pickFile = (path: string) =>
  h.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog
  }, path)

test('widgets can be added, removed, moved and resized, and stay after a restart', async () => {
  const page = await newTab()
  await page.getByRole('button', { name: 'Customise' }).click()
  const panel = page.getByRole('complementary', { name: 'Customise new tab' })

  await panel.getByRole('button', { name: 'Remove Quick AI' }).click()
  await expect(page.getByRole('region', { name: 'Quick AI' })).toHaveCount(0)
  // The ones not on the page wait behind one row, so the background and the clock's options are in reach.
  await expect(panel.getByRole('button', { name: 'Add Notes' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Add a widget' }).click()
  await panel.getByRole('button', { name: 'Add Notes' }).click()
  await expect(page.getByRole('textbox', { name: 'Notes', exact: true })).toBeVisible()
  await panel.getByRole('button', { name: 'Add Calendar' }).click()
  // Its width and when it shows are under its name.
  await panel.getByRole('button', { name: /^Calendar/ }).click()
  await panel.getByRole('radiogroup', { name: 'Calendar width' }).getByRole('radio', { name: 'Half width' }).click()
  await expect(panel.getByRole('button', { name: /^Calendar/ })).toContainText('half width')
  // The greeting isn't on the page until it's added (since 1.0.1).
  await panel.getByRole('button', { name: 'Add Greeting' }).click()
  await panel.getByRole('button', { name: 'Move Search up' }).click()
  // So are the clock and its options (since 1.2.4).
  await expect(panel.getByRole('switch', { name: '24-hour clock' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Add Clock' }).click()
  await panel.getByRole('textbox', { name: 'Your name' }).fill('Sam')
  await panel.getByRole('switch', { name: '24-hour clock' }).click()
  await expect(page.getByRole('heading', { name: /, Sam$/ })).toBeVisible()
  await expect(page.getByRole('timer')).not.toContainText(/AM|PM/i)

  await page.getByRole('textbox', { name: 'Notes', exact: true }).fill('Buy milk')
  // Notes save shortly after typing stops.
  await expect
    .poll(() => h.chrome.evaluate(() => window.scb.invoke('settings:get').then((s) => (s as { newTab: { notes: string } }).newTab.notes)))
    .toBe('Buy milk')
  await h.close()

  h = await launch(h.profile)
  const again = await newTab()
  await expect(again.getByRole('textbox', { name: 'Notes', exact: true })).toHaveValue('Buy milk')
  await expect(again.getByRole('heading', { name: /, Sam$/ })).toBeVisible()
  await expect(again.getByRole('region', { name: 'Quick AI' })).toHaveCount(0)
  const order = await again.locator('main > div > div').evaluateAll((items) => items.map((item) => item.querySelector('[role=search]') !== null))
  // Search was second, under the logo, and moved up to the top.
  expect(order.indexOf(true)).toBe(0)
})

test('a chosen picture appears, and a fake one is refused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scb-bg-'))
  const picture = join(dir, 'photo.png')
  const fake = join(dir, 'fake.png')
  writeFileSync(picture, PNG)
  writeFileSync(fake, '<svg onload="alert(1)"></svg>')

  const page = await newTab()
  await page.getByRole('button', { name: 'Customise' }).click()
  const panel = page.getByRole('complementary', { name: 'Customise new tab' })
  await panel.getByRole('radiogroup', { name: 'Background type' }).getByRole('radio', { name: 'Picture' }).click()

  await pickFile(fake)
  await panel.getByRole('button', { name: 'Choose' }).click()
  await expect(panel.getByRole('alert')).toContainText('PNG, JPEG')

  await pickFile(picture)
  await panel.getByRole('button', { name: 'Choose' }).click()
  const image = page.locator('img[src^="blob:"]')
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1)
  // The clock and greeting take the tone that reads on it: dark on this pale green, light once it's darkened.
  await expect(page.locator('.sc-newtab')).toHaveAttribute('data-tone', 'dark')
  await panel.getByRole('slider', { name: 'Darken' }).fill('80')
  await expect(page.locator('.sc-newtab')).toHaveAttribute('data-tone', 'light')
})

test('Quick AI answers on the page and carries on in the assistant', async () => {
  await go(h, 'sc://ai')
  const ai = await h.page('sc://ai')
  await ai.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await ai.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await ai.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await ai.getByRole('button', { name: 'Add provider' }).click()
  const picker = ai.getByRole('combobox', { name: 'Chat model for Mock AI' })
  await expect(ai.getByText('Connected, 1 model available')).toBeVisible()
  await picker.selectOption('mock-model')
  await expect(picker).toHaveValue('mock-model')

  await h.chrome.evaluate(() => window.scb.invoke('tabs:create'))
  const page = await newTab()
  expect(mock.requests).toHaveLength(0)
  await page.getByRole('textbox', { name: 'Ask a quick question' }).fill('What is rust?')
  await page.getByRole('textbox', { name: 'Ask a quick question' }).press('Enter')
  await expect(page.getByText('Hello there')).toBeVisible()
  expect(mock.requests.at(-1)?.body.messages?.at(-1)?.content).toBe('What is rust?')

  await page.getByRole('button', { name: 'Continue in Assistant' }).click()
  const assistant = await h.page('sc://assistant/?chat=')
  await expect(assistant.getByText('Hello there')).toBeVisible()
})

test('search and shortcuts open in the same tab', async () => {
  await go(h, site.url('/alpha'))
  await expect(activeTab(h)).toContainText('Alpha page')
  await h.chrome.evaluate(() => window.scb.invoke('tabs:create'))
  await expect(h.chrome.getByRole('tab')).toHaveCount(2)
  const page = await newTab()
  const shortcuts = page.getByRole('region', { name: 'Shortcuts' })
  await expect(shortcuts.getByRole('link', { name: /Alpha page/ })).toBeVisible()
  await page.getByRole('combobox', { name: 'Search or enter an address' }).fill(site.url('/alpha'))
  await page.getByRole('combobox', { name: 'Search or enter an address' }).press('Enter')
  await expect(activeTab(h)).toContainText('Alpha page')
  await expect(h.chrome.getByRole('tab')).toHaveCount(2)
})

test('the search box suggests bookmarks and history, with keyboard picking', async () => {
  await go(h, site.url('/alpha'))
  await expect(activeTab(h)).toContainText('Alpha page')
  // Still open, the page would be offered as Switch to tab in place of its history row.
  await go(h, site.url('/other'))
  await expect(activeTab(h)).toContainText('Other page')
  await h.chrome.evaluate(() => window.scb.invoke('tabs:create'))
  await expect(h.chrome.getByRole('tab')).toHaveCount(2)
  const page = await newTab()
  const box = page.getByRole('combobox', { name: 'Search or enter an address' })
  await box.fill('alpha')
  const list = page.getByRole('listbox', { name: 'Suggestions' })
  await expect(list.getByRole('option', { name: /Alpha page/ })).toBeVisible()
  await box.press('ArrowDown')
  await box.press('ArrowDown')
  await box.press('Enter')
  await expect(activeTab(h)).toContainText('Alpha page')
  await expect(h.chrome.getByRole('tab')).toHaveCount(2)
})

test('typing on a new tab goes to its search box, unless that is turned off', async () => {
  const page = await newTab()
  const box = page.getByRole('combobox', { name: 'Search or enter an address' })
  await page.getByRole('img', { name: 'scTerra' }).click()
  await page.keyboard.type('alpha one')
  await expect(box).toBeFocused()
  await expect(box).toHaveValue('alpha one')
  // On from what's there, once the box has been left.
  await page.getByRole('img', { name: 'scTerra' }).click()
  await expect(box).not.toBeFocused()
  // Shortcuts, keys with no letter and Space aren't typing.
  for (const key of ['Control+a', 'ArrowDown', 'Space', 'Shift', 'F6']) await page.keyboard.press(key)
  await expect(box).not.toBeFocused()
  // Another box keeps what's typed in it.
  await page.getByRole('textbox', { name: 'Ask a quick question' }).or(page.getByRole('button', { name: 'Set up' })).first().waitFor()
  await page.getByRole('button', { name: 'Customise' }).click()
  await page.getByRole('button', { name: 'Add a widget' }).click()
  await page.getByRole('button', { name: 'Add Greeting' }).click()
  await page.getByRole('textbox', { name: 'Your name' }).click()
  await page.keyboard.type('sam')
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue('sam')
  await page.getByRole('complementary', { name: 'Customise new tab' }).getByRole('button', { name: 'Close' }).click()
  await expect(box).toHaveValue('alpha one')

  await setSetting(h, { typeToSearch: false })
  await page.reload()
  await page.getByRole('img', { name: 'scTerra' }).click()
  await page.keyboard.type('beta')
  await expect(box).toHaveValue('')
  await expect(box).not.toBeFocused()
})

test('typing on a new tab without a search box goes to the address bar', async () => {
  await setSetting(h, { newTab: { ...DEFAULT_NEW_TAB, widgets: [{ id: 'clock', size: 'full' }] } })
  const page = await newTab()
  await page.reload()
  await page.getByRole('timer', { name: 'Clock' }).click()
  await page.keyboard.type('alpha', { delay: 30 })
  await expect(omnibox(h)).toHaveValue('alpha')
  await expect(omnibox(h)).toBeFocused()
  // Nothing is selected, so the next letter goes after them.
  expect(await omnibox(h).evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([5, 5])
})

test('typing with the keys in the browser’s own controls reaches the address bar on a new tab only', async () => {
  await newTab()
  await omnibox(h).focus()
  await omnibox(h).blur()
  await h.chrome.keyboard.type('gamma')
  await expect(omnibox(h)).toHaveValue('gamma')
  await go(h, site.url('/alpha'))
  await expect(activeTab(h)).toContainText('Alpha page')
  await expect(omnibox(h)).not.toBeFocused()
  await h.chrome.keyboard.type('delta')
  await expect(omnibox(h)).not.toBeFocused()
})
