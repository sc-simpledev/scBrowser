import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, newProfile, serveSite, setSetting, shortcut, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site | null = null
let server: Server | null = null
let mock: AiMock | null = null

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  mock?.server.closeAllConnections()
  mock?.server.close()
  mock = null
  site?.server.close()
  site = null
  server?.close()
  server = null
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>
/** Runs in the open tab's page, as after a click. */
const inPage = (code: string) => main((g, c) => g.scbTabs.contentsFor(g.scbTabs.active.id).executeJavaScript(c, true), code)
const urls = () => main((g) => g.scbTabs.searchRows().map((row: { url: string }) => row.url.replace(/\/$/, '')) as string[])

/** Starts serving, for what `serveSite` has no words for. */
async function serve(listener: Parameters<typeof createServer>[1]): Promise<string> {
  server = createServer(listener as never)
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

test('a link pressed again while scTerra is still starting opens beside the last session, not in place of it', async () => {
  site = await serveSite({ '/one': titled('One'), '/two': titled('Two'), '/link': titled('Link') })
  const profile = newProfile()
  h = await launch(profile)
  await setSetting(h, { httpsOnly: false, startup: 'restore' })
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toContainText('One')
  await main((g, url) => void g.scbTabs.create(url), site.url('/two'))
  await expect(activeTab(h)).toContainText('Two')
  await h.close()

  const saved = () => {
    const db = new DatabaseSync(join(profile, 'browser.db'), { readOnly: true })
    const { value } = db.prepare(`SELECT value FROM kv WHERE key = 'session'`).get() as { value: string }
    db.close()
    return (JSON.parse(value) as { tabs: { url: string }[] }).tabs.map((tab) => new URL(tab.url).pathname)
  }
  expect(saved()).toEqual(['/one', '/two'])
  const app: ElectronApplication = await electron.launch({ args: ['--no-proxy-server', resolve(__dirname, '../apps/desktop')], env: { ...(process.env as Record<string, string>), SCB_USER_DATA_DIR: profile, SCB_E2E: '1', SCB_FILTERS: '', SCTERRA_AI_URL: 'off' } })
  try {
    // A slow computer: the interface is still loading when the link comes, and for longer than a session waits to be saved.
    await app.evaluate(async ({ app, BrowserWindow }, url) => {
      while (!(globalThis as unknown as { scbCore?: unknown }).scbCore) await new Promise((wait) => setTimeout(wait, 5))
      BrowserWindow.getAllWindows()[0]!.webContents.stop()
      app.emit('second-instance', {}, ['scterra', 'app', url], process.cwd())
      await new Promise((wait) => setTimeout(wait, 1500))
    }, site.url('/link'))
    expect(saved()).toEqual(['/one', '/two'])
    await app.evaluate(({ app, BrowserWindow }) => void BrowserWindow.getAllWindows()[0]!.loadFile(process.getBuiltinModule('node:path').join(app.getAppPath(), 'out/renderer/index.html')))
    const open = () => app.evaluate(() => {
      const { scbTabs } = globalThis as unknown as { scbTabs: { active: { url: string } | null; searchRows: () => { url: string }[] } }
      return [scbTabs.searchRows().map((row) => new URL(row.url).pathname), scbTabs.active && new URL(scbTabs.active.url).pathname]
    })
    await expect.poll(open).toEqual([['/one', '/two', '/link'], '/link'])
    await expect.poll(saved).toEqual(['/one', '/two', '/link'])
  } finally {
    await app.close()
  }
})

test('scTerra starts when its saved data is damaged, and keeps the damaged file', async () => {
  const profile = newProfile()
  const nothing = 'nothing a database would hold '.repeat(400)
  writeFileSync(join(profile, 'browser.db'), nothing)
  h = await launch(profile)
  await expect(h.chrome.getByRole('tab')).toHaveCount(1)
  const kept = readdirSync(profile).filter((name) => /^browser-damaged-\d{14}\.db$/.test(name))
  expect(kept).toHaveLength(1)
  expect(readFileSync(join(profile, kept[0]!), 'utf8')).toBe(nothing)
})

test('a site forgotten when its last tab closes stays signed in while its tab moves to a new window, and is forgotten whole', async () => {
  site = await serveSite({ '/one': titled('One'), '/two': titled('Two') })
  h = await launch(undefined, ['--host-resolver-rules=MAP *.example.test 127.0.0.1'])
  await setSetting(h, { httpsOnly: false, forgetOnTabsClose: ['example.test'] })
  const at = (path: string) => site!.url(path).replace('127.0.0.1', 'app.example.test')
  await go(h, at('/one'))
  await expect(activeTab(h)).toContainText('One')
  await inPage(`document.cookie = 'signed=in; max-age=9999'; localStorage.setItem('token', 'mine'); 1`)
  await main((g) => void g.scbActions.moveTabToWindow(g.scbTabs.active.id, 'new'))
  const moved = () => main((g) => {
    const tabs = g.scbCore.windows[1]?.tabs
    const contents = tabs?.active && tabs.contentsFor(tabs.active.id)
    return contents && !contents.isLoading() ? contents.executeJavaScript('[document.title, document.cookie, localStorage.getItem("token")]') : null
  })
  await expect.poll(moved).toEqual(['One', 'signed=in', 'mine'])

  await main((g) => {
    const { tabs } = g.scbCore.windows[1]
    tabs.close(tabs.active.id)
  })
  const cookies = () => main((g) => g.scbCore.windows[0].window.webContents.session.cookies.get({ domain: 'app.example.test' }).then((all: unknown[]) => all.length) as Promise<number>)
  await expect.poll(cookies).toBe(0)
  await go(h, at('/two'))
  await expect(activeTab(h)).toContainText('Two')
  // Kept by exact address, so what a subdomain stored has to go by its own.
  await expect.poll(async () => { await inPage('location.reload(); 1').catch(() => undefined); return inPage('localStorage.getItem("token")').catch(() => 'loading') }).toBeNull()
})

test('a site forgotten when its last tab closes is forgotten as scTerra closes too, unless its tab comes back', async () => {
  site = await serveSite({ '/one': titled('One') })
  const profile = newProfile()
  const cookies = () => main((g) => g.scbTabs.window.webContents.session.cookies.get({ domain: '127.0.0.1' }).then((all: unknown[]) => all.length) as Promise<number>)
  h = await launch(profile)
  await setSetting(h, { httpsOnly: false, startup: 'restore', forgetOnTabsClose: ['127.0.0.1'] })
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toContainText('One')
  await inPage(`document.cookie = 'signed=in; max-age=9999'; 1`)
  await expect.poll(cookies).toBe(1)
  await h.close()
  h = await launch(profile)
  await expect(activeTab(h)).toContainText('One')
  expect(await cookies()).toBe(1)
  await setSetting(h, { startup: 'new-tab' })
  await h.close()
  h = await launch(profile)
  expect(await cookies()).toBe(0)
})

test('Forget this site isn’t undone by its own page writing the sign-in back as it goes', async () => {
  site = await serveSite({ '/one': titled('One', `<script>addEventListener('beforeunload', () => { document.cookie = 'signed=back; max-age=9999'; localStorage.setItem('token', 'back') })</script>`), '/two': titled('Two') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/two'))
  await expect(activeTab(h)).toContainText('Two')
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toContainText('One')
  await inPage(`document.cookie = 'signed=in; max-age=9999'; localStorage.setItem('token', 'mine'); 1`)
  await main((g) => g.scbCore.forgetSite('127.0.0.1'))
  // The tab is still there, at the same place, with its way back.
  await expect.poll(() => inPage('[document.title, document.cookie, localStorage.getItem("token"), document.visibilityState]').catch(() => null)).toEqual(['One', '', null, 'visible'])
  await expect.poll(() => main((g) => g.scbTabs.active.canGoBack as boolean)).toBe(true)
})

test('a page asking for a password several times over is answered once', async () => {
  const origin = await serve((req, res) => {
    if (!req.url!.startsWith('/api/')) return void res.writeHead(200, { 'content-type': 'text/html' }).end(titled('Panel', `<script>window.got = []; for (let i = 0; i < 4; i++) fetch('/api/' + i).then((r) => got.push(r.status))</script>`))
    res.writeHead(req.headers.authorization ? 200 : 401, { 'www-authenticate': 'Basic realm="Panel"' }).end()
  })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, origin)
  await expect(activeTab(h)).toContainText('Panel')
  const overlay = await h.overlay()
  const name = overlay.getByLabel(/user ?name/i)
  await name.fill('me')
  await overlay.getByLabel(/password/i).first().fill('secret')
  await overlay.getByLabel(/password/i).first().press('Enter')
  await expect.poll(() => inPage('got')).toEqual([200, 200, 200, 200])
  await expect(name).toHaveCount(0)
})

test('a download that breaks off can be tried again, and carries on from there', async () => {
  const whole = Buffer.from(Array.from({ length: 600_000 }, (_, n) => n % 251))
  let down = true
  const asked: (string | undefined)[] = []
  const origin = await serve((req, res) => {
    if (req.url !== '/big.bin') return void res.writeHead(200, { 'content-type': 'text/html' }).end(titled('Files', '<a href="/big.bin">big</a>'))
    asked.push(req.headers.range)
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0)
    res.writeHead(from ? 206 : 200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="big.bin"', 'content-length': whole.length - from, 'accept-ranges': 'bytes', etag: '"one"', ...(from ? { 'content-range': `bytes ${from}-${whole.length - 1}/${whole.length}` } : {}) })
    if (!down) return void res.end(whole.subarray(from))
    // Chromium tries a few times by itself before it gives up.
    res.write(whole.subarray(from, from + 20_000))
    setTimeout(() => res.destroy(), 50)
  })
  const downloadDir = mkdtempSync(join(tmpdir(), 'scb-dl-'))
  h = await launch()
  await setSetting(h, { httpsOnly: false, downloadDir })
  await go(h, origin)
  await expect(activeTab(h)).toContainText('Files')
  await inPage(`document.querySelector('a').click(); 1`)
  await go(h, 'sc://downloads')
  const list = (await h.page('sc://downloads')).getByRole('list', { name: 'Downloads' })
  await expect(list).toContainText('Failed')
  await expect(h.chrome.getByRole('button', { name: /^Downloads/ })).not.toHaveAccessibleName(/in progress/)
  down = false
  await list.getByRole('button', { name: 'Try again' }).click()
  await expect(list).toContainText('Done')
  expect(asked.at(-1)).toMatch(/^bytes=[1-9]/)
  expect(readFileSync(join(downloadDir, 'big.bin')).equals(whole)).toBe(true)
})

test('a notification in the list leads to its tab in another workspace, not to a second copy', async () => {
  site = await serveSite({ '/one': titled('One') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toContainText('One')
  await main((g, url) => {
    const { core, tabs } = { core: g.scbCore, tabs: g.scbTabs }
    core.services.permissions.set(new URL(url).origin, 'notifications', true)
    core.notifications.record({ url, title: 'Ping', body: '', tabId: tabs.active.id, hold: false })
    core.storeWorkspaces([...tabs.workspaceList(), { id: 'work', name: 'Work', focus: false }])
    tabs.switchWorkspace('work')
  }, site.url('/one'))
  await expect(activeTab(h)).toContainText('New tab')
  const before = await urls()
  await main((g) => void g.scbActions.notificationRows()[0].click())
  await expect(activeTab(h)).toContainText('One')
  expect(await urls()).toEqual(before)
})

test('Reset in the zoom menu goes to the person’s own page zoom, as Ctrl 0 does', async () => {
  site = await serveSite({ '/one': titled('One') })
  h = await launch()
  await setSetting(h, { httpsOnly: false, defaultZoom: 125 })
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toContainText('One')
  const zoom = () => main((g) => g.scbTabs.active.zoomPercent as number)
  await main((g) => g.scbTabs.setZoom(g.scbTabs.active.id, 2))
  await h.app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu)
    Menu.buildFromTemplate = (template) => {
      const zoom = template.find((row) => row.label?.startsWith('Zoom')) as { submenu: { label: string; click: () => void }[] } | undefined
      zoom?.submenu.find((row) => row.label === 'Reset')!.click()
      return zoom ? ({ popup: () => undefined } as never) : build(template)
    }
  })
  expect(await zoom()).toBe(200)
  await h.chrome.evaluate(() => window.scb.invoke('menu:open', 0, 0, false))
  expect(await zoom()).toBe(125)
})

test('closing the intro gives the window its own colours back', async () => {
  h = await launch(undefined, [], { SCB_WELCOME: '1' })
  const background = () => main((g) => (g.scbTabs.window.getBackgroundColor() as string).toLowerCase())
  await expect.poll(() => main((g) => g.scbTabs.active?.url as string)).toBe('sc://welcome/')
  await expect.poll(background).toBe('#e6eaeb')
  await shortcut(h, 'W')
  await expect.poll(() => main((g) => g.scbTabs.active?.url as string)).toBe('sc://newtab/')
  await expect.poll(background).not.toBe('#e6eaeb')
})

test('a tab a page opened by script stays when the tab that opened it is closed, or sleeps', async () => {
  site = await serveSite({ '/list': titled('List', `<button onclick="window.open('/item')">Open</button>`), '/item': titled('Item', '<p>Still here</p>') })
  h = await launch()
  await setSetting(h, { httpsOnly: false, popupsAllowed: ['127.0.0.1'] })
  await go(h, site.url('/list'))
  for (const leave of ['sleep', 'close']) {
    await expect(activeTab(h)).toContainText('List')
    const list = await main((g) => g.scbTabs.active.id as number)
    await inPage(`document.querySelector('button').click(); 1`)
    await expect(activeTab(h)).toContainText('Item')
    await main((g, [id, how]) => void g.scbTabs[how](id), [list, leave] as const)
    // Its page would go a moment after the other one's.
    await expect.poll(() => main((g) => [...g.scbTabs.tabs.values()].filter((tab: { view: unknown }) => tab.view).length as number)).toBe(1)
    await new Promise((wait) => setTimeout(wait, 500))
    expect(await inPage('document.body.innerText')).toContain('Still here')
    if (leave === 'sleep') {
      await main((g) => g.scbTabs.close(g.scbTabs.active.id))
      await expect.poll(() => main((g) => g.scbTabs.contentsFor(g.scbTabs.active.id)?.isLoading() as boolean | undefined)).toBe(false)
    }
  }
})

test('tab search brings back the closed tab that was picked, after another was closed from it', async () => {
  site = await serveSite({ '/a': titled('Report A'), '/b': titled('Report B'), '/c': titled('Report C') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/a'))
  await expect(activeTab(h)).toContainText('Report A')
  for (const [path, title] of [['/b', 'Report B'], ['/c', 'Report C']] as const) {
    await main((g, url) => void g.scbTabs.create(url), site.url(path))
    await expect(activeTab(h)).toContainText(title)
  }
  await main((g) => g.scbTabs.close(g.scbTabs.snapshot().tabs[0].id))
  await main((g) => g.scbActions.searchTabs())
  const overlay = await h.overlay()
  await overlay.getByRole('combobox', { name: 'Search tabs' }).fill('report')
  await expect(overlay.getByRole('option', { name: 'Report A, closed' })).toBeVisible()
  await overlay.getByRole('option').filter({ hasText: 'Report B' }).first().hover()
  await overlay.getByRole('button', { name: 'Close Report B' }).click()
  await expect(overlay.getByRole('button', { name: 'Close Report B' })).toHaveCount(0)
  await overlay.getByRole('option', { name: 'Report A, closed' }).click()
  await expect(activeTab(h)).toContainText('Report A')
})

test('a reply that’s ready says so when its chat is in another workspace, and leads there', async () => {
  mock = await startAiMock()
  h = await launch()
  await go(h, 'sc://ai')
  const setup = await h.page('sc://ai')
  await setup.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await setup.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await setup.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await setup.getByRole('combobox', { name: 'API format' }).selectOption('openai')
  await setup.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
  await setup.getByRole('button', { name: 'Add provider' }).click()
  await expect(setup.getByText('Connected, 1 model available')).toBeVisible()
  await setup.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption('mock-model')
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  await expect(page.getByRole('textbox', { name: /message/i }).first()).toBeVisible()
  await h.app.evaluate(({ Notification }) => {
    Notification.isSupported = () => true
    Notification.prototype.show = function (this: Electron.Notification) {
      Object.assign(globalThis, { said: this })
    }
  })
  await main((g) => g.scbCore.storeWorkspaces([...g.scbTabs.workspaceList(), { id: 'work', name: 'Work', focus: false }]))
  const chat = await main((g) => g.scbTabs.active.id as number)
  let answer = () => {}
  mock.hold = new Promise((done) => (answer = done))
  await page.getByRole('textbox', { name: /message/i }).first().fill('Hello there')
  await page.keyboard.press('Enter')
  await expect.poll(() => mock!.requests.length).toBe(1)
  await main((g) => g.scbTabs.switchWorkspace('work'))
  answer()
  await expect.poll(() => main((g) => g.said?.title as string | undefined)).toBe('scTerra Assistant')
  await main((g) => void g.said.emit('click'))
  await expect.poll(() => main((g) => [g.scbTabs.workspace.id, g.scbTabs.active.id])).toEqual(['main', chat])
})
