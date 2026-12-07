import { expect, test } from '@playwright/test'
import { go, launch, serveSite, setSetting, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site | null = null

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  site = null
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>
const activeId = () => main((g) => g.scbTabs.active.id as number)
const tabCount = () => main((g) => g.scbTabs.snapshot().tabs.length as number)
const pid = (id: number) => main((g, tab) => g.scbTabs.contentsFor(tab)?.getOSProcessId() as number, id)
/** Ties up the page's process for good, as a page stuck in a loop does. */
const hang = (id: number) => main((g, tab) => void g.scbTabs.contentsFor(tab).executeJavaScript('setTimeout(() => { for (;;) {} }, 0); 1'), id)
/** What the page answers, or null if it doesn't within a second. */
const answer = (id: number) =>
  main(
    (g, tab) =>
      // A page being replaced answers with an error, which counts as no answer yet.
      Promise.race([Promise.resolve(g.scbTabs.contentsFor(tab)?.executeJavaScript('document.title')).catch(() => null), new Promise((resolve) => setTimeout(() => resolve(null), 1000))]),
    id
  ) as Promise<string | null>

async function stuckOnSecondPage() {
  site = await serveSite({ '/one': titled('One', '<a href="/two">two</a>'), '/two': titled('Two') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/one'))
  await expect.poll(async () => (await h.page('/one')).title()).toBe('One')
  await go(h, site.url('/two'))
  const id = await activeId()
  await expect.poll(() => answer(id)).toBe('Two')
  const before = await pid(id)
  await hang(id)
  await expect.poll(() => answer(id)).toBeNull()
  return { id, before, tabs: await tabCount() }
}

test('Reload starts a stuck page again in a new process, at the same place, with its history', async () => {
  const { id, before, tabs } = await stuckOnSecondPage()
  await h.chrome.evaluate((tab) => window.scb.invoke('tabs:reload', tab), id)
  await expect.poll(() => answer(id), { timeout: 15000 }).toBe('Two')
  expect(await pid(id)).not.toBe(before)
  expect(await activeId()).toBe(id)
  expect(await tabCount()).toBe(tabs)
  expect(await main((g, tab) => g.scbTabs.contentsFor(tab).navigationHistory.canGoBack() as boolean, id)).toBe(true)
})

test('a page Chromium calls stuck gets a bar, Restart page brings it back, and the hang is logged', async () => {
  const { id, before } = await stuckOnSecondPage()
  await main((g, tab) => g.scbTabs.contentsFor(tab).emit('unresponsive'), id)
  const bar = h.chrome.getByRole('alert').filter({ hasText: 'This page isn’t responding.' })
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Restart page' }).click()
  await expect(bar).toHaveCount(0)
  await expect.poll(() => answer(id), { timeout: 15000 }).toBe('Two')
  expect(await pid(id)).not.toBe(before)
  expect(await main((g) => (g.scbReporter.list() as { kind: string; reason: string }[]).some((entry) => entry.kind === 'page' && entry.reason === 'unresponsive'))).toBe(true)
})

test('Wait puts the bar away while the page is still stuck, and it comes back if the page stops again later', async () => {
  const { id } = await stuckOnSecondPage()
  const emit = (event: string) => main((g, [tab, name]) => g.scbTabs.contentsFor(tab).emit(name), [id, event] as const)
  await emit('unresponsive')
  const bar = h.chrome.getByRole('alert').filter({ hasText: 'This page isn’t responding.' })
  await bar.getByRole('button', { name: 'Wait' }).click()
  await expect(bar).toHaveCount(0)
  await emit('responsive')
  await emit('unresponsive')
  await expect(bar).toBeVisible()
})

test('Settings offers to remember admin rights, off to begin with, and says why it can’t turn on here', async () => {
  test.skip(process.platform !== 'linux', 'Linux only')
  h = await launch()
  await go(h, 'sc://settings/#about')
  const page = await h.page('sc://settings')
  const row = page.getByText('Remember admin rights', { exact: true }).locator('xpath=ancestor::*[.//button[@role="switch"]][1]')
  const toggle = row.getByRole('switch', { name: 'Remember admin rights' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(row).toContainText('Asks for your password once')
  // No pkexec here: it says so rather than pretending a password was refused.
  await main(() => (process.env.PATH = '/nonexistent'))
  await toggle.click()
  await expect(row).toContainText('no pkexec')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
})

test('a site can’t move its popup on to another sc:// page once the person has taken it to one', async () => {
  site = await serveSite({ '/opener': titled('Opener'), '/stay': titled('Stays open') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/opener'))
  const opener = await h.page('/opener')
  await opener.mouse.click(5, 5)
  await opener.evaluate((url) => void ((window as never as { popup: Window | null }).popup = window.open(url, 'kept', 'width=500,height=600')), site.url('/stay'))
  await expect(h.chrome.getByRole('tab', { selected: true })).toContainText('Stays open')
  // The person takes that tab to History, from the address bar.
  const popup = await activeId()
  await main((g, tab) => g.scbTabs.navigate(tab, 'sc://history/'), popup)
  const urlOf = (tab: number) => main((g, id) => g.scbTabs.contentsFor(id)?.getURL() as string, tab)
  await expect.poll(() => urlOf(popup)).toMatch(/^sc:\/\/history/)
  await opener.evaluate(() => void ((window as never as { popup: Window }).popup.location.href = 'sc://settings/#privacy'))
  await opener.waitForTimeout(800)
  expect(await urlOf(popup)).toMatch(/^sc:\/\/history/)
})

test('right-click menus are scTerra’s own: Copy works on the page, a submenu opens by key, and a click elsewhere only closes it', async () => {
  site = await serveSite({ '/words': titled('Words', '<p id="w" style="font-size:24px">Pick these words</p>') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/words'))
  const page = await h.page('/words')
  const pickWords = () =>
    page.evaluate(() => {
      const range = document.createRange()
      range.selectNodeContents(document.getElementById('w')!)
      getSelection()!.removeAllRanges()
      getSelection()!.addRange(range)
    })
  await h.app.evaluate(({ clipboard }) => clipboard.writeText('before'))
  await pickWords()
  await page.locator('#w').click({ button: 'right' })
  const overlay = await h.overlay()
  const menu = overlay.getByRole('menu')
  await expect(menu).toHaveCount(1)
  // Next to the click, not wherever the pointer happens to be.
  const box = (await menu.boundingBox())!
  const word = (await page.locator('#w').boundingBox())!
  expect(Math.abs(box.y - word.y - word.height / 2)).toBeLessThan(60)
  const copy = menu.getByRole('menuitem', { name: 'Copy', exact: true })
  await expect(copy).toContainText('Ctrl+C')
  await copy.click()
  await expect(menu).toHaveCount(0)
  await expect.poll(() => h.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Pick these words')

  // From the keyboard: down to Ask AI, right into its rows, left back out, Escape away.
  await pickWords()
  await page.locator('#w').click({ button: 'right' })
  await expect(menu).toHaveCount(1)
  const ask = menu.getByRole('menuitem', { name: 'Ask AI' })
  await ask.focus()
  await overlay.keyboard.press('ArrowRight')
  await expect(ask).toHaveAttribute('aria-expanded', 'true')
  await expect(overlay.getByRole('menuitem', { name: 'Ask about selection…' })).toBeFocused()
  await overlay.keyboard.press('ArrowLeft')
  await expect(overlay.getByRole('menu')).toHaveCount(1)
  await expect(ask).toBeFocused()
  await overlay.keyboard.press('Escape')
  await expect(overlay.getByRole('menu')).toHaveCount(0)

  // A click beside it closes it and does nothing else.
  const tabs = await tabCount()
  await page.locator('#w').click({ button: 'right' })
  await expect(menu).toHaveCount(1)
  await overlay.mouse.click(5, 300)
  await expect(menu).toHaveCount(0)
  expect(await tabCount()).toBe(tabs)
})
