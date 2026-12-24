import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { activeTab, go, launch, newProfile, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** What 1.0.5's bug scan found and left, fixed afterwards. */

let h: Harness
let site: Site
let home = ''

test.beforeEach(async () => {
  site = await serveSite({
    '/one': titled('One'),
    '/two': titled('Two'),
    '/three': titled('Three'),
    '/notify': titled('Notify', '<button id="ask" onclick="Notification.requestPermission().then(r => document.title = r)">ask</button>'),
    // Asks as the page loads, before anyone could click: the question has to stay up all the same.
    '/where': titled('Where', '<script>navigator.geolocation.getCurrentPosition(() => undefined, () => undefined)</script>')
  })
})

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site.server.close()
  if (home) rmSync(home, { recursive: true, force: true })
  home = ''
})

const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>

test("a site's question goes away when its page does, and isn't remembered", async () => {
  h = await launch()
  const overlay = await h.overlay()
  const prompt = overlay.getByRole('alertdialog')

  await go(h, site.url('/where'))
  await expect(prompt).toContainText('wants to know your location')
  // Still there a moment later: the page's own load doesn't count as leaving it.
  await h.chrome.waitForTimeout(800)
  await expect(prompt).toContainText('wants to know your location')
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toHaveText('One')
  await expect(prompt).toHaveCount(0)

  await go(h, site.url('/notify'))
  const tab = await h.page('/notify')
  await tab.locator('#ask').click()
  await expect(prompt).toContainText('wants to show notifications')
  await tab.reload()
  await expect(prompt).toHaveCount(0)
  // Nothing was decided, so it asks again.
  await tab.locator('#ask').click()
  await expect(prompt).toContainText('wants to show notifications')
})

test('the update screen keeps pages hidden when the tab changes under it', async () => {
  h = await launch()
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toHaveText('One')
  await main((g, url: string) => g.scbTabs.create(url), site.url('/two'))
  await expect(activeTab(h)).toHaveText('Two')
  const pageShown = () => main((g) => g.scbTabs.tabs.get(g.scbTabs.active.id).view.getVisible()) as Promise<boolean>
  const setPhase = (patch: object) => main((g, value: object) => g.scbUpdates.set(value), patch)

  await setPhase({ phase: 'installing', version: '9.9.9' })
  await expect.poll(pageShown).toBe(false)
  await main((g) => g.scbTabs.activate(g.scbTabs.snapshot().tabs[0].id))
  expect(await pageShown()).toBe(false)
  await main((g, url: string) => g.scbTabs.create(url), site.url('/three'))
  expect(await pageShown()).toBe(false)

  await setPhase({ phase: 'error', error: 'It failed' })
  await expect.poll(pageShown).toBe(true)
})

test("a closed tab's note reopens that tab, even after another has closed", async () => {
  h = await launch()
  await go(h, site.url('/one'))
  for (const path of ['/two', '/three']) await main((g, url: string) => g.scbTabs.create(url), site.url(path))
  await expect(activeTab(h)).toHaveText('Three')

  const one = h.chrome.getByRole('tab', { name: /One/ })
  await one.hover()
  await one.getByRole('button', { name: 'Close tab' }).click()
  await expect(one).toHaveCount(0)
  // Another closes while the note is up, by a key or the page itself.
  await main((g, url: string) => g.scbTabs.close(g.scbTabs.snapshot().tabs.find((tab: { url: string }) => tab.url === url).id), site.url('/two'))
  await expect(h.chrome.getByRole('tab', { name: /Two/ })).toHaveCount(0)

  const overlay = await h.overlay()
  const note = overlay.getByRole('status').filter({ hasText: 'Closed “One”' })
  await note.getByRole('button', { name: 'Reopen' }).click()
  await expect(h.chrome.getByRole('tab', { name: /One/ })).toBeVisible()
  await expect(h.chrome.getByRole('tab', { name: /Two/ })).toHaveCount(0)
})

test('Site blocker shows Focus Mode off once a timed session ends', async () => {
  h = await launch()
  await setSetting(h, { focusMode: true, focusUntil: Date.now() + 3000 })
  await go(h, 'sc://blocker')
  const page = await h.page('sc://blocker')
  const focus = page.getByRole('switch', { name: 'Focus Mode' })
  await expect(focus).toBeChecked()
  await expect(focus).not.toBeChecked({ timeout: 10_000 })
})

test("Welcome's Import imports once however fast it's pressed", async () => {
  // A home with Chrome's bookmarks in it, for the Welcome page to find.
  home = mkdtempSync(join(tmpdir(), 'scb-home-'))
  const chrome = join(home, '.config', 'google-chrome', 'Default')
  mkdirSync(chrome, { recursive: true })
  const bookmark = (name: string, url: string) => ({ type: 'url', name, url })
  writeFileSync(join(chrome, 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { type: 'folder', name: 'Bookmarks bar', children: [bookmark('Alpha', 'https://alpha.example/'), bookmark('Beta', 'https://beta.example/')] } } }))
  h = await launch(newProfile(), [], { SCB_WELCOME: '1', HOME: home, XDG_CONFIG_HOME: join(home, '.config') })
  const page = await h.page('sc://welcome')
  await page.getByRole('button', { name: 'Skip intro' }).click()
  await expect(page.getByRole('heading', { name: 'Bring your world with you' })).toBeVisible()
  const row = page.locator('.sc-welcome-row', { hasText: 'Google Chrome' })
  await row.getByRole('button', { name: 'Import' }).dblclick()
  await expect(row).toContainText('Added 2 bookmarks and 0 history entries')
  await expect(row.getByRole('button', { name: 'Imported' })).toBeDisabled()
})
