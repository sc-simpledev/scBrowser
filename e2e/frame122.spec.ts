import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { connect, createServer as createSocket, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import { activeTab, go, launch, newProfile, omnibox as box, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** The browser's frame, 1.2.2: what a hunt through tabs, windows, workspaces, the VPN and site permissions found. */
let h: Harness
let site: Site | null = null
let server: Server | null = null

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  site = null
  server?.closeAllConnections()
  server?.close()
  server = null
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>
const inPage = (code: string) => main((g, c) => g.scbTabs.contentsFor(g.scbTabs.active.id).executeJavaScript(c, true), code)
const titles = () => main((g) => g.scbTabs.searchRows().map((row: { title: string }) => row.title) as string[])

/** A real press on something in the open tab, which the pop-up blocker counts, unlike a script's click. */
const press = (selector: string, button: 'left' | 'middle' = 'left') =>
  main(
    async (g, { selector, button }) => {
      const contents = g.scbTabs.contentsFor(g.scbTabs.active.id)
      const { x, y, width, height } = await contents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)
      const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2), button, clickCount: 1 }
      contents.sendInputEvent({ type: 'mouseDown', ...at })
      contents.sendInputEvent({ type: 'mouseUp', ...at })
    },
    { selector, button }
  )

test('a file a page makes itself opens in a new tab, from a button or a link', async () => {
  // In a button's own handler, `URL` alone is the document's address.
  const made = `window.URL.createObjectURL(new Blob(['<title>Statement</title>Balance'], { type: 'text/html' }))`
  site = await serveSite({ '/bank': titled('Bank', `<button onclick="window.open(${made.replaceAll('"', '&quot;')})">Statement</button> <a target="_blank">Same</a><script>document.querySelector('a').href = ${made}</script>`) })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/bank'))
  await expect(activeTab(h)).toContainText('Bank')
  const bank = await main((g) => g.scbTabs.active.id as number)
  for (const [selector, button] of [['button', 'left'], ['a', 'left'], ['a', 'middle']] as const) {
    await press(selector, button)
    await expect.poll(titles, `${button} on ${selector}`).toEqual(['Bank', 'Statement'])
    // A middle click opens it behind.
    expect(await main((g) => g.scbTabs.active.title)).toBe(button === 'middle' ? 'Bank' : 'Statement')
    // Nothing could load it again later, so it isn't saved.
    expect(await main((g) => g.scbTabs.session().tabs.length)).toBe(1)
    await main((g, keep) => {
      for (const row of g.scbTabs.searchRows()) if (row.id !== keep) g.scbTabs.close(row.id)
    }, bank)
  }
})

test('a download that asks for a new tab leaves no empty one behind', async () => {
  site = await serveSite({ '/files': titled('Files', `<a href="/file.txt" target="_blank">Get it</a>`) })
  h = await launch()
  await setSetting(h, { httpsOnly: false, downloadDir: mkdtempSync(join(tmpdir(), 'scb-downloads-')) })
  await go(h, site.url('/files'))
  await expect(activeTab(h)).toContainText('Files')
  await press('a')
  const done = () => main((g) => g.scbCore.downloads.list().map((one: { state: string; path: string }) => [one.state, one.path]) as string[][])
  await expect.poll(done).toHaveLength(1)
  await expect.poll(async () => (await done())[0]![0]).toBe('completed')
  expect(existsSync((await done())[0]![1]!)).toBe(true)
  await expect.poll(titles).toEqual(['Files'])
  expect(await main((g) => g.scbTabs.recentlyClosed())).toEqual([])
  // From another app, or typed: the same, with the page that was open back in front.
  await main((g, url) => void g.scbTabs.create(url), site.url('/file.txt'))
  await expect.poll(async () => (await done()).length).toBe(2)
  await expect.poll(titles).toEqual(['Files'])
})

test('a tab doesn’t sleep while words typed in it haven’t been sent', async () => {
  site = await serveSite({ '/form': titled('Form', `<input type="search" aria-label="Search"><textarea></textarea>`) })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/form'))
  await expect(activeTab(h)).toContainText('Form')
  const id = await main((g) => g.scbTabs.active.id as number)
  const page = await h.page('/form')
  await page.locator('textarea').click()
  await page.keyboard.type('a long answer')
  await main((g) => void g.scbTabs.create())
  const later = async () => {
    await main((g) => g.scbTabs.sleepIdle(60_000, Date.now() + 3_600_000))
    // The page is asked, and the answer waits for the next look.
    await new Promise((done) => setTimeout(done, 300))
    return main((g, tab) => g.scbTabs.snapshot().tabs.find((one: { id: number }) => one.id === tab).isSleeping as boolean, id)
  }
  expect([await later(), await later()]).toEqual([false, false])
  expect(await page.locator('textarea').inputValue()).toBe('a long answer')
  // Sent, with only a search left in the page: nothing to lose.
  await page.locator('textarea').evaluate((field: { value: string }) => (field.value = ''))
  await page.getByLabel('Search').evaluate((field: { value: string }) => (field.value = 'cats'))
  await later()
  expect(await later()).toBe(true)
})

test('pages in a link preview or the side panel open no windows nobody asked for', async () => {
  site = await serveSite({ '/start': titled('Start'), '/ad': titled('Ad', `<button onclick="window.open('/wanted')">More</button><script>for (const wait of [50, 400]) setTimeout(() => window.open('/spam'), wait)</script>`), '/spam': titled('Spam'), '/wanted': titled('Wanted') })
  h = await launch()
  await setSetting(h, { httpsOnly: false, sidebarSites: [{ url: site.url('/ad'), title: 'Ad' }] })
  await go(h, site.url('/start'))
  await expect(activeTab(h)).toContainText('Start')
  await main((g, url) => g.scbActions.previewLink(url, g.scbTabs.contentsFor(g.scbTabs.active.id)), site.url('/ad'))
  await expect((await h.overlay()).getByRole('dialog', { name: /^Preview of/ })).toContainText('Ad')
  await h.chrome.evaluate((url) => window.scb.invoke('sidebar-sites:toggle', url), site.url('/ad'))
  await new Promise((done) => setTimeout(done, 1500))
  expect(await titles()).toEqual(['Start'])
  // One somebody presses for still opens, as a tab.
  await h.app.evaluate(async ({ webContents }) => {
    const contents = webContents.getAllWebContents().find((one) => one.getURL().endsWith('/ad'))!
    const { x, y } = await contents.executeJavaScript(`document.querySelector('button').getBoundingClientRect().toJSON()`)
    for (const type of ['mouseDown', 'mouseUp'] as const) contents.sendInputEvent({ type, x: Math.round(x + 8), y: Math.round(y + 8), button: 'left', clickCount: 1 })
  })
  await expect.poll(titles).toEqual(['Start', 'Wanted'])
})

test('with the VPN on, calls from the side panel and link previews can’t go round it', async () => {
  site = await serveSite({ '/start': titled('Start'), '/chat': titled('Chat'), '/link': titled('Link') })
  h = await launch()
  await setSetting(h, { httpsOnly: false, sidebarSites: [{ url: site.url('/chat'), title: 'Chat' }] })
  await go(h, site.url('/start'))
  await expect(activeTab(h)).toContainText('Start')
  await h.chrome.evaluate((url) => window.scb.invoke('sidebar-sites:toggle', url), site.url('/chat'))
  // The VPN here leads nowhere, so a page asked for through it soon says it couldn't load: it still counts as that page.
  const policies = () => h.app.evaluate(({ webContents }) => Object.fromEntries(webContents.getAllWebContents().flatMap((one) => {
    const address = one.getURL().startsWith('sc://error') ? new URL(one.getURL()).searchParams.get('url')! : one.getURL()
    return /^http:/.test(address) ? [[new URL(address).pathname, one.getWebRTCIPHandlingPolicy()]] : []
  })))
  await expect.poll(policies).toEqual({ '/start': 'default', '/chat': 'default' })
  await main(async (g) => {
    await g.scbVpn.add('http://127.0.0.1:9#Local', null)
    await g.scbVpn.setEnabled(true)
  })
  await main((g, url) => g.scbActions.previewLink(url, g.scbTabs.contentsFor(g.scbTabs.active.id)), site.url('/link'))
  await expect.poll(policies).toEqual({ '/start': 'disable_non_proxied_udp', '/chat': 'disable_non_proxied_udp', '/link': 'disable_non_proxied_udp' })
})

test('with the VPN on, what’s typed in the address bar goes to the search engine through it', async () => {
  h = await launch()
  await main(async (g) => {
    await g.scbVpn.add('http://127.0.0.1:9#Local', null)
    await g.scbVpn.setEnabled(true)
  })
  const routes = () => h.app.evaluate(async ({ session }) => {
    const used = [session.defaultSession, session.fromPartition('scb-search-suggestions')]
    return Promise.all(used.map((one) => one.resolveProxy('https://search.example/')))
  })
  await expect.poll(routes).toEqual(['PROXY 127.0.0.1:9', 'PROXY 127.0.0.1:9'])
})

test('a name typed without https:// can still be opened when its site only has plain HTTP', async () => {
  site = await serveSite({ '/': titled('Plain') })
  h = await launch(undefined, ['--host-resolver-rules=MAP plain.example.test 127.0.0.1'])
  await setSetting(h, { httpsOnly: false })
  const address = site.url('').replace('http://127.0.0.1', 'plain.example.test')
  await go(h, address)
  const page = await h.page('sc://error')
  await page.getByRole('button', { name: 'Continue without HTTPS' }).click()
  await expect(activeTab(h)).toContainText('Plain')
  // Asked for over HTTPS by name, there's no such offer.
  await go(h, `https://${address}/secure`)
  await expect.poll(() => main((g) => g.scbTabs.active.url)).toContain('sc://error')
  await expect((await h.page('sc://error')).getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect((await h.page('sc://error')).getByRole('button', { name: 'Continue without HTTPS' })).toBeHidden()
})

test('popups come back after one that couldn’t be drawn', async () => {
  h = await launch()
  const overlay = await h.overlay()
  await expect(overlay.locator('#root')).toBeAttached()
  await h.app.evaluate(({ webContents }) => {
    const contents = webContents.getAllWebContents().find((one) => one.getURL().endsWith('overlay.html'))!
    contents.send('overlay:state', { state: { permission: { x: 0, y: 0, prompt: { requestId: 1, origin: 'not an address', permissions: ['location'] } } }, origin: { x: 0, y: 0 } })
  })
  await new Promise((done) => setTimeout(done, 300))
  await main((g) => g.scbActions.togglePalette())
  await expect(overlay.getByRole('combobox')).toBeVisible()
})

test('a window closed with a link preview open is gone for good', async () => {
  site = await serveSite({ '/start': titled('Start'), '/link': titled('Link') })
  h = await launch()
  const errors: string[] = []
  h.app.process().stderr?.on('data', (data: Buffer) => String(data).includes('Uncaught') && errors.push(String(data)))
  await setSetting(h, { httpsOnly: false })
  await main((g, url) => void g.scbActions.openWindow(url), site.url('/start'))
  await expect.poll(() => main((g) => g.scbCore.windows[1]?.tabs.active?.title)).toBe('Start')
  await main((g, url) => {
    const { actions, tabs, window } = g.scbCore.windows[1]
    actions.previewLink(url, tabs.contentsFor(tabs.active.id))
    // Something else drawn over the page as well, which is still there as the preview goes.
    actions.notify('Link copied')
    window.close()
  }, site.url('/link'))
  await expect.poll(() => main((g) => g.scbCore.windows.length)).toBe(1)
  expect(errors).toEqual([])
})

test('a link preview or side panel says when its page doesn’t load, and one opened for a download goes', async () => {
  site = await serveSite({ '/start': titled('Start') })
  const dead = 'http://127.0.0.1:9/'
  h = await launch()
  await setSetting(h, { httpsOnly: false, sidebarSites: [{ url: dead, title: 'Dead' }], downloadDir: mkdtempSync(join(tmpdir(), 'scb-downloads-')) })
  await go(h, site.url('/start'))
  await expect(activeTab(h)).toContainText('Start')
  const card = (await h.overlay()).getByRole('dialog', { name: /^Preview of/ })
  const preview = (url: string) => main((g, link) => g.scbActions.previewLink(link, g.scbTabs.contentsFor(g.scbTabs.active.id)), url)
  await preview(dead)
  await expect((await h.page('sc://error')).getByRole('heading', { name: 'This page didn’t load' })).toBeVisible()
  // It still goes by the address that was asked for.
  await expect(card).toHaveAccessibleName('Preview of 127.0.0.1:9')
  await preview(site.url('/file.txt'))
  await expect.poll(() => main((g) => g.scbCore.downloads.list().length)).toBe(1)
  await expect(card).toHaveCount(0)
  await h.chrome.evaluate((url) => window.scb.invoke('sidebar-sites:toggle', url), dead)
  await expect((await h.page('sc://error')).getByRole('heading', { name: 'This page didn’t load' })).toBeVisible()
  expect(await h.chrome.evaluate(() => window.scb.invoke('sidebar-sites:state'))).toMatchObject({ url: dead, home: dead })
})

test('a page in a link preview can ask for a permission, over the page', async () => {
  site = await serveSite({ '/start': titled('Start'), '/map': titled('Map', `<script>navigator.geolocation.getCurrentPosition(() => (document.title = 'Found'), (error) => (document.title = 'Refused ' + error.code))</script>`) })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/start'))
  await expect(activeTab(h)).toContainText('Start')
  await main((g, url) => g.scbActions.previewLink(url, g.scbTabs.contentsFor(g.scbTabs.active.id)), site.url('/map'))
  const overlay = await h.overlay()
  const question = overlay.getByRole('alertdialog').or(overlay.getByRole('dialog', { name: /location/i }))
  await expect(question.getByRole('button', { name: 'Block' })).toBeVisible()
  const top = () => main((g) => {
    const { children } = g.scbTabs.window.contentView
    return children.at(-1).webContents.getURL().split('/').at(-1) as string
  })
  // The question is over the previewed page, which goes back on top once it's answered.
  await expect.poll(top).toBe('overlay.html')
  await expect(question.getByRole('button', { name: 'Block' })).toBeEnabled()
  await question.getByRole('button', { name: 'Block' }).click()
  await expect(overlay.getByRole('dialog', { name: /^Preview of/ })).toContainText('Refused 1')
  await expect.poll(top).toBe('map')
})

test('scTerra opened again, or given a link, as it closes starts again with it', async () => {
  site = await serveSite({ '/slow': titled('Slow', `<script>addEventListener('beforeunload', () => { const until = Date.now() + 400; while (Date.now() < until); })</script>`), '/link': titled('Link') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/slow'))
  await expect(activeTab(h)).toContainText('Slow')
  const open = (link: string) => h.app.evaluate(({ app }, url) => {
    const seen = globalThis as unknown as { again?: string[][] }
    seen.again ??= []
    app.relaunch = (options) => void seen.again!.push(options?.args ?? [])
    app.emit('second-instance', {}, ['scterra', app.getAppPath(), url], process.cwd())
  }, link)
  // Closing one window of two: the link opens in the one that stays.
  await main((g) => void g.scbActions.openWindow())
  await expect.poll(() => main((g) => g.scbCore.windows[1]?.tabs.active?.url)).toContain('sc://newtab')
  await main((g) => {
    g.scbCore.windows[0].window.focus()
    g.scbCore.lastFocused = g.scbCore.windows[0]
    g.scbCore.windows[0].window.close()
  })
  await open(site.url('/link'))
  await expect.poll(() => main((g) => g.scbCore.windows.map((one: { tabs: { searchRows: () => { title: string }[] } }) => one.tabs.searchRows().map((row) => row.title)))).toEqual([['New tab', 'Link']])
  // Closing the last: it's asked to start again with the link.
  const again = await h.app.evaluate(({ app }, [slow, link]) => {
    const { again, scbCore } = globalThis as unknown as { again: string[][]; scbCore: { windows: { window: { close: () => void }; tabs: { create: (url: string) => number } }[] } }
    void slow
    scbCore.windows[0]!.window.close()
    app.emit('second-instance', {}, ['scterra', app.getAppPath(), link], process.cwd())
    return again.map((args) => args.slice(1))
  }, [site.url('/slow'), site.url('/link')] as const)
  expect(again).toEqual([[site.url('/link')]])
})

test('a workspace’s VPN: said when it fails, given up when left while connecting, and on from the start', async () => {
  // TOGGLE.md is asked for as the VPN turns on, so holding its answer back holds the connecting.
  let hold = false
  const waiting: (() => void)[] = []
  server = createServer((_req, res) => {
    if (hold) waiting.push(() => res.end('on'))
    else res.end('on')
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const env = { SCB_XRAY: '/nowhere/xray', SCB_VPN_TOGGLE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` }
  h = await launch(undefined, [], env)
  await setSetting(h, { startup: 'restore', vpnAutoFastest: false })
  const vpn = () => main((g) => g.scbVpn.summary() as { enabled: boolean; connecting: boolean })
  const open = (id: string) => main((g, workspace) => g.scbTabs.switchWorkspace(workspace), id)
  await main(async (g) => {
    await g.scbVpn.add('trojan://key@t.example:443#Needs the core', null)
    g.scbCore.storeWorkspaces([{ id: 'main', name: 'Personal', focus: false }, { id: 'work', name: 'Work', focus: false, vpn: true }])
  })
  const overlay = await h.overlay()
  await open('work')
  await expect(overlay.getByRole('status')).toHaveText(/Couldn't turn the VPN on for Work/)
  await open('main')

  await main(async (g) => {
    await g.scbVpn.add('http://127.0.0.1:9#Local', null)
    await g.scbVpn.select(g.scbVpn.state().connections[1].id)
  })
  hold = true
  await open('work')
  await expect.poll(async () => (await vpn()).connecting).toBe(true)
  await open('main')
  hold = false
  waiting.splice(0).forEach((answer) => answer())
  await expect.poll(vpn).toMatchObject({ enabled: false, connecting: false })
  await new Promise((done) => setTimeout(done, 500))
  expect(await vpn()).toMatchObject({ enabled: false, connecting: false })

  await open('work')
  await expect.poll(vpn).toMatchObject({ enabled: true, connecting: false })
  const { profile } = h
  await h.close()
  h = await launch(profile, [], env)
  expect(await main((g) => g.scbTabs.workspace.name)).toBe('Work')
  await expect.poll(vpn).toMatchObject({ enabled: true, connecting: false })
  await open('main')
  await expect.poll(vpn).toMatchObject({ enabled: false, connecting: false })
})

test('a PDF that a form was sent for opens, as asking for its address again wouldn’t bring it', async () => {
  const asked: string[] = []
  server = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`)
    if (req.url === '/statement' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/pdf' })
      return res.end('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
    }
    res.writeHead(req.url === '/form' ? 200 : 405, { 'content-type': 'text/html' })
    res.end(req.url === '/form' ? titled('Bank', '<form method="post" action="/statement"><button>Statement</button></form>') : 'Method not allowed')
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, `${at}/form`)
  await expect(activeTab(h)).toContainText('Bank')
  await press('button')
  await expect.poll(() => main((g) => g.scbTabs.active.url)).toBe(`${at}/statement`)
  await expect.poll(() => inPage('document.contentType').catch(() => null)).toBe('application/pdf')
  expect(asked).not.toContain('GET /statement')
})

test('a site just forgotten stays out of history as its open tab loads again', async () => {
  site = await serveSite({ '/one': titled('One', `<script>history.replaceState(null, '', '/one#loaded')</script>`), '/two': titled('Two') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toContainText('One')
  const visited = () => main((g) => g.scbCore.services.history.list('', 10, 0).map((entry: { url: string }) => new URL(entry.url).pathname) as string[])
  await expect.poll(visited).toContain('/one')
  await main((g) => g.scbCore.forgetSite('127.0.0.1'))
  await expect.poll(() => inPage('document.readyState').catch(() => null)).toBe('complete')
  await new Promise((done) => setTimeout(done, 300))
  expect(await visited()).toEqual([])
  await go(h, site.url('/two'))
  await expect.poll(visited).toEqual(['/two'])
})

test('a sign-in with no end date lasts until the next start, and a frame’s own cookie stays its own', async () => {
  const cookies = new Map<string, string>()
  server = createServer((req, res) => {
    cookies.set(req.url!, req.headers.cookie ?? '')
    if (req.url === '/frame') res.setHeader('set-cookie', 'apart=1; Path=/; Secure; SameSite=None; Partitioned')
    if (req.url === '/in') res.setHeader('set-cookie', ['signed=in; Path=/; HttpOnly', 'other=1; Path=/'])
    if (req.url === '/out') res.setHeader('set-cookie', 'other=; Path=/; Max-Age=0')
    res.setHeader('content-type', 'text/html')
    res.end(titled(req.url!.slice(1), req.url === '/in' ? `<iframe src="${at('frame', 'localhost')}"></iframe>` : ''))
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const at = (path: string, host = '127.0.0.1') => `http://${host}:${(server!.address() as AddressInfo).port}/${path}`
  const switches = ['--host-resolver-rules=MAP localhost 127.0.0.1']
  h = await launch(undefined, switches)
  await setSetting(h, { httpsOnly: false })
  await go(h, at('in'))
  await expect(activeTab(h)).toContainText('in')
  await expect.poll(() => cookies.has('/frame')).toBe(true)
  await go(h, at('out'))
  await expect(activeTab(h)).toContainText('out')
  // The frame's site opened by itself doesn't get what it kept for the page it was in.
  await go(h, at('visit', 'localhost'))
  await expect(activeTab(h)).toContainText('visit')
  expect(cookies.get('/visit')).toBe('')
  const { profile } = h
  await h.close()
  h = await launch(profile, switches)
  await go(h, at('again'))
  await expect(activeTab(h)).toContainText('again')
  expect(cookies.get('/again')).toBe('signed=in')
})

test('a site can’t name the person’s cameras and microphones until it’s let use them', async () => {
  site = await serveSite({ '/call': titled('Call') })
  h = await launch(undefined, ['--use-fake-device-for-media-stream'])
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/call'))
  await expect(activeTab(h)).toContainText('Call')
  const named = () => inPage(`navigator.mediaDevices.enumerateDevices().then((all) => [...new Set(all.filter((one) => one.label).map((one) => one.kind))].sort())`)
  expect(await named()).toEqual([])
  // Asked how things stand, it isn't told they're refused, or it wouldn't ask to use them.
  expect(await inPage(`navigator.permissions.query({ name: 'camera' }).then((status) => status.state)`)).toBe('granted')
  const use = (what: string) => inPage(`navigator.mediaDevices.getUserMedia({ ${what}: true }).then((stream) => stream.getTracks().map((track) => track.kind), (error) => error.name)`)
  const overlay = await h.overlay()
  const question = overlay.getByRole('alertdialog', { name: 'Site permission' })
  const camera = use('video')
  await expect(question).toContainText('camera')
  await question.getByRole('button', { name: 'Allow' }).click()
  expect(await camera).toEqual(['video'])
  expect(await named()).toEqual(['videoinput'])
  const microphone = use('audio')
  await expect(question).toContainText('microphone')
  await question.getByRole('button', { name: 'Block' }).click()
  expect(await microphone).toBe('NotAllowedError')
  // Allowed once, it isn't asked again, and the tab stays awake while it may be recording.
  expect(await use('video')).toEqual(['video'])
  const id = await main((g) => g.scbTabs.active.id as number)
  await main((g) => void g.scbTabs.create())
  await main((g) => g.scbTabs.sleepIdle(60_000, Date.now() + 3_600_000))
  expect(await main((g, tab) => g.scbTabs.snapshot().tabs.find((one: { id: number }) => one.id === tab).isSleeping as boolean, id)).toBe(false)
})

test('tabs just closed go from Recently closed with the history they’re part of', async () => {
  site = await serveSite({ '/one': titled('One'), '/two': titled('Two'), '/three': titled('Three') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/one'))
  await expect(activeTab(h)).toContainText('One')
  const closed = () => main((g) => g.scbCore.windows.flatMap((one: { tabs: { recentlyClosed: () => { url: string }[] } }) => one.tabs.recentlyClosed()).map((tab: { url: string }) => new URL(tab.url).pathname) as string[])
  const openAndClose = (url: string) => main((g, address) => g.scbTabs.close(g.scbTabs.create(address)), url)
  await openAndClose(site.url('/two'))
  await openAndClose('http://other.localhost:9/kept')
  expect(await closed()).toEqual(['/kept', '/two'])
  await main((g) => g.scbCore.forgetSite('127.0.0.1'))
  expect(await closed()).toEqual(['/kept'])
  await openAndClose(site.url('/three'))
  await go(h, 'sc://history')
  const page = await h.page('sc://history')
  // Only cookies: what was closed isn't among them.
  await page.evaluate(() => (window as never as { scbInternal: { invoke: (...args: unknown[]) => Promise<void> } }).scbInternal.invoke('data:clear', 'hour', ['cookies']))
  expect(await closed()).toEqual(['/three', '/kept'])
  await page.evaluate(() => (window as never as { scbInternal: { invoke: (...args: unknown[]) => Promise<void> } }).scbInternal.invoke('data:clear', 'hour', ['history']))
  expect(await closed()).toEqual([])
})

test('a link given while scTerra is still starting opens in its first window, not nowhere', async () => {
  test.skip(process.platform !== 'linux', 'Held at the start by the Linux install window')
  site = await serveSite({ '/link': titled('Link') })
  const home = mkdtempSync(join(tmpdir(), 'scb-home-'))
  writeFileSync(join(home, 'scTerra.AppImage'), 'not really an AppImage')
  const { CHROME_DESKTOP: _desktop, ...inherited } = process.env
  const app = await electron.launch({
    args: ['--no-proxy-server', resolve(__dirname, '../apps/desktop')],
    env: { ...inherited, HOME: home, XDG_DATA_HOME: join(home, 'share'), SCB_USER_DATA_DIR: newProfile(), SCB_E2E: '1', SCTERRA_AI_URL: 'off', SCB_INSTALLER_APPIMAGE: join(home, 'scTerra.AppImage'), SCB_INSTALLER_APPDIR: home } as Record<string, string>
  })
  try {
    const asking = await app.firstWindow()
    const later = asking.getByRole('button', { name: 'Not now' }).last()
    await later.waitFor()
    await app.evaluate(({ app }, url) => void app.emit('second-instance', {}, ['scterra', app.getAppPath(), url], process.cwd()), site.url('/link'))
    await later.click()
    const windows = () => app.evaluate(() => (globalThis as unknown as { scbCore?: { windows: { tabs: { searchRows: () => { title: string }[] } }[] } }).scbCore?.windows.map((one) => one.tabs.searchRows().map((row) => row.title).filter((title) => title !== 'New tab')))
    await expect.poll(windows).toEqual([['Link']])
  } finally {
    await app.close()
  }
})

test('Restart in a private window opens another, as its own folder goes with it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scterra-private-'))
  h = await launch(undefined, [`--private=${dir}`])
  await setSetting(h, { accent: 'iris' })
  await go(h, 'sc://flags')
  const page = await h.page('sc://flags')
  await h.app.evaluate(({ app }) => {
    const seen = Object.assign(globalThis as unknown as { again: string[][] }, { again: [] })
    process.getBuiltinModule('node:child_process').spawn = ((_program: string, args: string[]) => (seen.again.push(args), { unref: () => undefined })) as never
    app.relaunch = (options) => void seen.again.push(options?.args ?? [])
    // Kept open to look at, then let close as it would.
    const { quit } = app
    app.quit = () => void (app.quit = quit)
  })
  await page.evaluate(() => (window as never as { scbInternal: { invoke: (...args: unknown[]) => Promise<void> } }).scbInternal.invoke('browser:restart'))
  const started = await main((g) => g.again as string[][])
  expect(started).toHaveLength(1)
  const next = started[0]!.find((arg) => arg.startsWith('--private='))!.slice('--private='.length)
  expect(next).not.toBe(dir)
  expect(JSON.parse(readFileSync(join(next, 'seed.json'), 'utf8')).settings.accent).toBe('iris')
  rmSync(next, { recursive: true, force: true })
})

test('an address as long as a playground’s opens, is suggested, starred and taken out of history', async () => {
  site = await serveSite({ '/play': titled('Playground') })
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  const long = `${site.url('/play')}#code/${'aB3-'.repeat(5000)}`
  await box(h).click()
  await box(h).fill(long)
  await box(h).press('Enter')
  await expect(activeTab(h)).toContainText('Playground')
  await h.chrome.getByRole('button', { name: /^Bookmark this page/ }).click()
  await expect.poll(() => main((g) => g.scbCore.services.bookmarks.list().map((one: { url: string }) => one.url.length))).toEqual([long.length])
  await (await h.overlay()).getByRole('button', { name: 'Save' }).click()
  // In another tab it's offered as the open tab, a bookmark and history, with its address cut short.
  await h.chrome.evaluate(() => window.scb.invoke('tabs:create'))
  await box(h).pressSequentially('playgr')
  await expect((await h.overlay()).getByRole('option', { name: /Playground/ }).first()).toBeVisible()
  await box(h).press('Escape')
  // Edited, it's more than anything is searched for with, and the list goes rather than staying as it was.
  await box(h).fill(`${long}x`)
  await expect((await h.overlay()).getByRole('option', { name: /Playground/ })).toHaveCount(0)
  await go(h, 'sc://history')
  const page = await h.page('sc://history')
  await page.evaluate((url) => (window as never as { scbInternal: { invoke: (...args: unknown[]) => Promise<void> } }).scbInternal.invoke('history:delete', url), long)
  expect(await main((g) => g.scbCore.services.history.list('', 10, 0).length as number)).toBe(0)
})

test('a page in the side panel or a link preview that wants a password can be signed in to', async () => {
  server = createServer((req, res) => {
    if (req.url === '/start') return void res.writeHead(200, { 'content-type': 'text/html' }).end(titled('Start'))
    const ok = req.headers.authorization === `Basic ${Buffer.from('sam:secret').toString('base64')}`
    res.writeHead(ok ? 200 : 401, { 'content-type': 'text/html', ...(ok ? {} : { 'www-authenticate': `Basic realm="${req.url}"` }) }).end(titled(ok ? 'Inside' : 'Kept out'))
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  h = await launch()
  // By another name, as signing in to one page of a site does for its others.
  const panel = `${at.replace('127.0.0.1', 'localhost')}/panel`
  await setSetting(h, { httpsOnly: false, sidebarSites: [{ url: panel, title: 'Router' }] })
  await go(h, `${at}/start`)
  await expect(activeTab(h)).toContainText('Start')
  const overlay = await h.overlay()
  const question = overlay.getByRole('dialog', { name: 'Sign in' })
  const signIn = async (realm: string) => {
    await expect(question).toContainText(realm)
    await question.getByLabel('Username').fill('sam')
    await question.getByLabel('Password').fill('secret')
    await question.getByRole('button', { name: 'Sign in' }).click()
    await expect(question).toHaveCount(0)
  }
  await main((g, url) => g.scbActions.previewLink(url, g.scbTabs.contentsFor(g.scbTabs.active.id)), `${at}/preview`)
  await signIn('/preview')
  await expect(overlay.getByRole('dialog', { name: /^Preview of/ })).toContainText('Inside')
  await overlay.getByRole('dialog', { name: /^Preview of/ }).getByRole('button', { name: /close/i }).click()
  await h.chrome.evaluate((url) => window.scb.invoke('sidebar-sites:toggle', url), panel)
  await signIn('/panel')
  await expect.poll(() => h.chrome.evaluate(() => window.scb.invoke('sidebar-sites:state'))).toMatchObject({ title: 'Inside' })
})

test('a mail address pressed in the side panel or a link preview asks to open the mail app', async () => {
  const mail = (name: string) => titled(name, `<a id="write" href="mailto:sam@example.com">Write</a><a id="blank" target="_blank" href="mailto:kim@example.com">Write too</a>`)
  site = await serveSite({ '/start': titled('Start'), '/panel': mail('Panel'), '/look': mail('Look') })
  h = await launch()
  await h.app.evaluate(({ app, shell }) => {
    app.getApplicationNameForProtocol = () => 'Letters'
    const seen = Object.assign(globalThis as unknown as { opened: string[] }, { opened: [] })
    shell.openExternal = async (url) => void seen.opened.push(url)
  })
  await setSetting(h, { httpsOnly: false, sidebarSites: [{ url: site.url('/panel'), title: 'Panel' }] })
  await go(h, site.url('/start'))
  await expect(activeTab(h)).toContainText('Start')
  const overlay = await h.overlay()
  const question = overlay.getByRole('dialog').filter({ hasText: 'Letters' }).or(overlay.getByRole('alertdialog').filter({ hasText: 'Letters' }))
  const ask = async (path: string, link: string, choice: string) => {
    // Playwright's own click waits for the page a link leads to, and this one leads to none.
    await (await h.page(path)).evaluate((selector) => document.querySelector<HTMLElement>(selector)!.click(), link)
    await expect(question).toBeVisible()
    await question.getByRole('button', { name: choice, exact: true }).click()
    await expect(question).toHaveCount(0)
  }
  await main((g, url) => g.scbActions.previewLink(url, g.scbTabs.contentsFor(g.scbTabs.active.id)), site.url('/look'))
  await ask('/look', '#write', 'Open')
  await ask('/look', '#blank', 'Cancel')
  await overlay.getByRole('dialog', { name: /^Preview of/ }).getByRole('button', { name: /close/i }).click()
  await h.chrome.evaluate((url) => window.scb.invoke('sidebar-sites:toggle', url), site.url('/panel'))
  await ask('/panel', '#blank', 'Open')
  expect(await main((g) => g.opened as string[])).toEqual(['mailto:sam@example.com', 'mailto:kim@example.com'])
})

test('link hints, the part picker, the region picker and the JSON view work on pages with strict rules of their own', async () => {
  server = createServer((req, res) => {
    // As YouTube has it for markup, and GitHub's API for everything.
    if (req.url === '/data.json') return void res.writeHead(200, { 'content-type': 'application/json', 'content-security-policy': "default-src 'none'" }).end('{"a":[1,2]}')
    const links = Array.from({ length: 20 }, (_, i) => `<a href="/n${i}">${i}</a> `).join('')
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'none'; style-src 'none'; require-trusted-types-for 'script'; trusted-types 'none'" }).end(titled(req.url!, `<div>${links}</div><footer id="foot">Foot</footer>`))
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, `${at}/start`)
  await expect(activeTab(h)).toContainText('/start')
  // What the page's rules refuse is said in its console.
  await main((g) => {
    g.refused = [] as string[]
    g.scbTabs.contentsFor(g.scbTabs.active.id).on('console-message', (event: { message: string }) => g.refused.push(event.message))
  })
  const refused = () => main((g) => g.refused as string[])
  const key = (keyCode: string) =>
    main((g, code) => {
      const contents = g.scbTabs.contentsFor(g.scbTabs.active.id)
      for (const type of ['keyDown', 'char', 'keyUp']) contents.sendInputEvent({ type, keyCode: code })
    }, keyCode)
  const hosts = () => inPage('document.documentElement.lastElementChild.tagName')
  await main((g) => void g.scbActions.linkHints())
  await expect.poll(hosts).toBe('DIV')
  await key('s')
  await key('d')
  await expect(activeTab(h)).toContainText('/n2')

  const command = (id: string) => h.overlay().then((overlay) => overlay.evaluate((one) => void (window as never as { scbOverlay: { invoke: (...args: unknown[]) => void } }).scbOverlay.invoke('overlay:palette-run', one), id))
  await command('hide-part')
  await expect.poll(hosts).toBe('SCTERRA-PICKER')
  await press('#foot')
  await expect.poll(() => main((g) => JSON.stringify(g.scbCore.services.settings.get().hiddenElements) as string)).toContain('#foot')

  await command('ask-region')
  await expect.poll(hosts).toBe('DIV')
  await key('Escape')
  await expect.poll(hosts).not.toBe('DIV')
  expect(await refused()).toEqual([])

  await go(h, `${at}/data.json`)
  await expect.poll(() => inPage(`document.querySelectorAll('scterra-json').length`).catch(() => 0)).toBe(1)
  expect(await refused()).toEqual([])
})

test('Back in a woken tab that’s still loading goes back, with nothing loaded over it', async () => {
  let waking = false
  server = createServer((req, res) => {
    // The page the tab was on never answers the second time.
    if (waking && req.url === '/beta') return
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(titled(req.url!))
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, `${at}/alpha`)
  await expect(activeTab(h)).toContainText('/alpha')
  await go(h, `${at}/beta`)
  await expect(activeTab(h)).toContainText('/beta')
  waking = true
  await h.app.evaluate(({ app }) => {
    const seen = Object.assign(globalThis as unknown as { loads: string[]; scbTabs: { active: { id: number }; create: () => void; sleep: (id: number) => void } }, { loads: [] })
    const { id } = seen.scbTabs.active
    seen.scbTabs.create()
    seen.scbTabs.sleep(id)
    app.on('web-contents-created', (_event, contents) => {
      contents.on('did-start-navigation', ({ url }) => void seen.loads.push(new URL(url).pathname))
      contents.on('did-fail-load', (_failed, code, _why, url) => void seen.loads.push(`${code} ${new URL(url).pathname}`))
    })
  })
  await h.chrome.getByRole('tab', { name: '/beta' }).click()
  const back = h.chrome.getByRole('button', { name: 'Back' })
  await expect.poll(() => main((g) => g.loads as string[])).toEqual(['/beta'])
  await back.click()
  await expect(activeTab(h)).toContainText('/alpha')
  expect(await main((g) => g.loads as string[])).toEqual(['/beta', '/alpha'])
})

/** A SOCKS server, for a VPN, that takes down what it's asked for and passes on only `known`, to the test's own site. */
async function socksTo(known: string) {
  const asked: string[] = []
  const socks = createSocket((client) => {
    client.on('error', () => undefined)
    client.once('data', () => {
      client.write(Buffer.from([5, 0]))
      client.once('data', (request) => {
        const host = request.subarray(5, 5 + request[4]!).toString()
        asked.push(host)
        if (host !== known) return void client.end(Buffer.from([5, 5, 0, 1, 0, 0, 0, 0, 0, 0]))
        const { hostname, port } = new URL(site!.url('/'))
        const upstream = connect(Number(port), hostname, () => {
          client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
          client.pipe(upstream).pipe(client)
        })
        upstream.on('error', () => client.destroy())
      })
    })
  })
  await new Promise<void>((done) => socks.listen(0, '127.0.0.1', done))
  return { port: (socks.address() as AddressInfo).port, asked, close: () => socks.close() }
}

test('with the VPN on, extensions come from the Chrome Web Store through it', async () => {
  site = await serveSite({})
  const { port, asked, close } = await socksTo('icon.test')
  h = await launch()
  await main(async (g, port) => {
    await g.scbVpn.add(`socks5://127.0.0.1:${port}#Local`, null)
    await g.scbVpn.setEnabled(true)
  }, port)
  // What the store's page asks for when Add to scTerra is pressed.
  const result = await h.app.evaluate(async ({ dialog, ipcMain }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as never
    const { scbTabs } = globalThis as unknown as { scbTabs: { active: { id: number }; contentsFor: (id: number) => unknown } }
    const begin = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => Promise<{ result: string }>> })._invokeHandlers.get('chromeWebstore.beginInstall')!
    const manifest = JSON.stringify({ manifest_version: 3, name: 'Test', version: '1' })
    return begin({ sender: scbTabs.contentsFor(scbTabs.active.id), senderFrame: { origin: 'https://chromewebstore.google.com', isDestroyed: () => false } }, { id: 'a'.repeat(32), manifest, localizedName: 'Test', iconUrl: 'http://icon.test/icon.png' })
  })
  close()
  expect(asked).toEqual(expect.arrayContaining(['icon.test', 'clients2.google.com']))
  expect(result).toMatchObject({ result: 'install_error' })
})

test('with the VPN on, a tool server is reached through it, and one that has moved says so', async () => {
  const tools = createServer((request, response) => {
    let sent = ''
    request.on('data', (data) => (sent += data)).on('end', () => {
      if (request.url === '/moved') return void response.writeHead(307, { location: '/mcp' }).end()
      if (request.method !== 'POST') return void response.writeHead(405).end()
      const { id, method } = JSON.parse(sent) as { id?: number; method: string }
      if (id === undefined) return void response.writeHead(202).end()
      const result = method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'Test', version: '1' } } : { tools: [{ name: 'look', inputSchema: { type: 'object' } }] }
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }))
    })
  })
  await new Promise<void>((done) => tools.listen(0, '127.0.0.1', done))
  site = { url: (path: string) => `http://127.0.0.1:${(tools.address() as AddressInfo).port}${path}`, server: tools } as Site
  // A name only the VPN knows.
  const { port, asked, close } = await socksTo('tools.test')
  h = await launch()
  await go(h, 'sc://assistant/?mode=code')
  const page = await h.page('sc://assistant')
  const ask = (channel: string, ...args: unknown[]) => page.evaluate(([name, rest]) => (window as any).scbInternal.invoke(name, ...(rest as unknown[])), [channel, args] as const)
  const shown = async (name: string) => ((await ask('coder:setup')) as { mcp: { name: string; state: string; error: string | null; tools: string[] }[] }).mcp.find((one) => one.name === name)!
  for (const [name, path] of [['tools', 'mcp'], ['old', 'moved']]) await ask('coder:mcp-save', { name, type: 'http', url: `http://tools.test/${path}`, headers: {}, enabled: true })
  await main(async (g, at) => {
    await g.scbVpn.add(`socks5://127.0.0.1:${at}#Local`, null)
    await g.scbVpn.setEnabled(true)
  }, port)
  await ask('coder:mcp-restart', 'tools')
  await ask('coder:mcp-restart', 'old')
  expect(await shown('tools')).toMatchObject({ state: 'ready', error: null, tools: ['look'] })
  expect(asked).toContain('tools.test')
  expect((await shown('old')).error).toContain('use the new address')
  close()
})
