import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, setSetting, type Harness } from './app'

/** The scStudios look: the frame reaches the window buttons, and nothing at the window's foot is cut off. */
let h: Harness
let mock: AiMock | null = null
test.afterEach(async () => {
  await h?.close()
  mock?.server.closeAllConnections()
  mock?.server.close()
  mock = null
})

test('the strip behind the window buttons is the frame’s own colour, whatever the accent, tint and theme', async () => {
  test.skip(process.platform === 'darwin', 'A Mac draws its buttons on the page')
  h = await launch()
  await h.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!
    const set = window.setTitleBarOverlay.bind(window)
    window.setTitleBarOverlay = (options) => {
      ;(globalThis as any).strip = options
      set(options)
    }
  })
  const strip = () => h.app.evaluate(() => (globalThis as any).strip as { color: string; symbolColor: string } | undefined)
  const drawn = () =>
    h.chrome.evaluate(() => {
      const canvas = new OffscreenCanvas(1, 1).getContext('2d')!
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.background = 'var(--sc-frame)'
      canvas.fillStyle = getComputedStyle(probe).backgroundColor
      canvas.fillRect(0, 0, 1, 1)
      probe.remove()
      return `#${[...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((part) => part.toString(16).padStart(2, '0')).join('')}`
    })
  const seen = new Set<string>()
  for (const patch of [{ accent: 'ember' }, { accentTint: true }, { theme: 'dark' }, { accentTint: false }, { accent: 'teal' }, { theme: 'light' }]) {
    const before = await drawn()
    await setSetting(h, patch)
    await expect.poll(drawn).not.toBe(before)
    await expect.poll(async () => (await strip())?.color).toBe(await drawn())
    seen.add(await drawn())
  }
  expect(seen.size).toBe(6)
  expect(await drawn()).toBe('#dfebea')
})

test('a tab’s title has the whole tab until the pointer is on it, and its close button still answers', async () => {
  h = await launch()
  for (const tabLayout of ['vertical', 'horizontal'] as const) {
    await setSetting(h, { tabLayout })
    await h.app.evaluate(() => (globalThis as any).scbTabs.create('sc://history', { activate: false }))
    const tab = h.chrome.getByRole('tab', { name: 'History' })
    await expect(tab).toHaveCount(1)
    const title = tab.getByText('History', { exact: true })
    const width = async () => (await title.boundingBox())!.width
    await h.chrome.mouse.move(700, 400)
    const wide = await width()
    await tab.hover()
    await expect(tab.getByRole('button', { name: 'Close tab' })).toBeInViewport()
    await expect.poll(async () => wide - (await width())).toBeGreaterThan(20)
    await tab.getByRole('button', { name: 'Close tab' }).click()
    await expect(tab).toHaveCount(0)
  }
})

test('a button at the window’s foot has its tooltip above it, and one at the top below', async () => {
  h = await launch()
  const tip = (await h.overlay()).locator('.sc-tooltip')
  const bounds = () => h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.map((view) => view.getBounds()))
  for (const [name, side] of [['Search tabs', 'above'], ['Reload', 'below']] as const) {
    const button = h.chrome.getByRole('button', { name, exact: true })
    await button.hover()
    await expect(tip).toContainText(name)
    const box = (await button.boundingBox())!
    const inside = await h.chrome.evaluate(() => innerHeight)
    // The view holding it is the only one this shallow.
    const view = (await bounds()).find((one) => one.height === 28)!
    expect(side === 'above' ? view.y + view.height <= box.y : view.y >= box.y + box.height).toBe(true)
    expect(view.y + view.height).toBeLessThanOrEqual(inside)
    await h.chrome.mouse.move(700, 300)
    await expect(tip).toHaveCount(0)
  }
})

test('Terra Code says what a run changed even when the model ends without a word, and undoing a moved photo brings it back whole', async () => {
  test.skip(process.platform === 'win32', 'The commands are for a Unix shell')
  const folder = mkdtempSync(join(tmpdir(), 'scb-sort-'))
  const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x80, 0x81, 0x0a, 0x00, 0xc3, 0x28])
  writeFileSync(join(folder, 'beach.jpg'), photo)
  writeFileSync(join(folder, 'notes.txt'), 'hello\n')
  try {
    h = await launch()
    mock = await startAiMock()
    await go(h, 'sc://ai')
    const ai = await h.page('sc://ai')
    await ai.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
    await ai.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
    await ai.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
    await ai.getByRole('combobox', { name: 'API format' }).selectOption('openai')
    await ai.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
    await ai.getByRole('button', { name: 'Add provider' }).click()
    await expect(ai.getByText('Connected, 1 model available')).toBeVisible()
    await ai.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption('mock-model')
    await setSetting(h, { coderFolder: folder, coderMode: 'auto', coderNotify: false })
    mock.queue.push('```tool\n{"tool":"run","command":"mkdir Pictures && mv beach.jpg Pictures/ && rm notes.txt"}\n```', 'Done.')
    await go(h, 'sc://assistant/?mode=code')
    const page = await h.page('sc://assistant')
    await page.getByRole('textbox', { name: 'Describe a change' }).fill('Sort this folder')
    await page.getByRole('textbox', { name: 'Describe a change' }).press('Enter')
    const outcome = page.getByRole('region', { name: 'How the run ended' })
    await expect(outcome).toContainText('Finished, 2 files changed')
    await expect(outcome).toContainText('beach.jpg → Pictures/beach.jpg')
    await expect(outcome).toContainText('notes.txt')
    expect(existsSync(join(folder, 'beach.jpg'))).toBe(false)
    if (process.env.SCB_FRAME_OUT) await page.screenshot({ path: join(process.env.SCB_FRAME_OUT, 'outcome.png') })
    // The photo isn't text, so it's moved back rather than written out again, which used to damage it.
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    const review = page.getByRole('region', { name: 'Review changes' })
    await review.getByRole('button', { name: 'Put all back' }).click()
    await review.getByRole('button', { name: 'Put all back' }).click()
    await expect.poll(() => existsSync(join(folder, 'beach.jpg')) && readFileSync(join(folder, 'beach.jpg')).equals(photo)).toBe(true)
    // The files go back one after another.
    await expect.poll(() => existsSync(join(folder, 'notes.txt')) && readFileSync(join(folder, 'notes.txt'), 'utf8')).toBe('hello\n')
    expect(existsSync(join(folder, 'Pictures/beach.jpg'))).toBe(false)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('Focus stats with nothing timed yet is one sentence and one button, to the timer', async () => {
  h = await launch()
  await go(h, 'sc://stats')
  const page = await h.page('sc://stats')
  await expect(page.getByRole('heading', { name: 'Focus stats' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('once you’ve timed something')
  await expect(page.locator('main').getByRole('button')).toHaveCount(1)
  await expect(page.getByText('Last 7 days')).toHaveCount(0)
  await page.getByRole('button', { name: 'Open the timer' }).click()
  await expect((await h.page('sc://focus')).getByRole('heading', { name: 'Focus timer' })).toBeVisible()
})

test('a button that asks first turns red while it asks, in a panel and on the page', async () => {
  h = await launch()
  for (const [address, name, question] of [['sc://settings/#ai', 'Delete all', 'Are you sure?'], ['sc://vpn', 'Remove VPN', 'Remove the VPN?']] as const) {
    await go(h, address)
    const page = await h.page(address.split('/#')[0]!)
    await page.getByRole('button', { name, exact: true }).click()
    const asking = page.getByRole('button', { name: question })
    const [red, green] = await asking.evaluate((element) => [...getComputedStyle(element).backgroundColor.matchAll(/[\d.]+/g)].map(([part]) => Number(part)))
    expect(red!, address).toBeGreaterThan(green! * 2)
    expect(await asking.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(255, 255, 255)')
    // It forgets by itself.
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible({ timeout: 8000 })
  }
})
