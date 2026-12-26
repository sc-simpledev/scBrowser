import { expect, test } from '@playwright/test'
import { activeTab, go, launch, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** Claude or ChatGPT in the assistant's side panel (1.2.3), with local pages standing in for both. */

let h: Harness
let site: Site

const CLAUDE = `<!doctype html><title>Claude</title><body style="margin:0">
<textarea id="box" autofocus></textarea><p id="who">signed out</p>
<button id="sign-in" onclick="window.open('/sign-in', 'auth', 'width=500,height=600')">Sign in</button>
<a id="docs" href="/docs" target="_blank">Docs</a>
<script>addEventListener('message', (e) => (document.querySelector('#who').textContent = e.data))</script>`

test.beforeEach(async () => {
  site = await serveSite({
    '/claude': CLAUDE,
    '/chatgpt': titled('ChatGPT'),
    '/sign-in': `<!doctype html><title>Sign in</title><button onclick="opener.postMessage('signed in', '*'); window.close()">Continue</button>`,
    '/docs': titled('Docs'),
    '/page': titled('Page', '<p>Words to ask about.</p>')
  })
  h = await launch(undefined, [], { SCB_CHAT_SITE_CLAUDE: site.url('/claude'), SCB_CHAT_SITE_CHATGPT: site.url('/chatgpt') })
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/page'))
  await expect(activeTab(h)).toContainText('Page')
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.closeAllConnections()
  site.server.close()
})

const own = () => h.chrome.getByRole('complementary', { name: 'Assistant', exact: true })
const panel = (name: string) => h.chrome.getByRole('complementary', { name, exact: true })
const toggle = () => h.chrome.getByRole('button', { name: 'Assistant', exact: true }).click()
/** Picks from the menu under the panel's name, which scTerra draws over the window. */
async function choose(from: string, name: RegExp) {
  await h.chrome.getByRole('button', { name: `${from}: choose the assistant here` }).click()
  await (await h.overlay()).getByRole('menuitemradio', { name }).click()
}
/** The site's page: where it is in the window, and whether it's drawn. */
const view = (path: string) =>
  h.app.evaluate(({ BaseWindow }, path) => {
    const found = BaseWindow.getAllWindows()[0]!.contentView.children.find((child) => (child as Electron.WebContentsView).webContents?.getURL().endsWith(path))
    return found ? { ...found.getBounds(), shown: found.getVisible() } : null
  }, path)
const run = (path: string, code: string) =>
  h.app.evaluate(({ webContents }, [path, code]) => webContents.getAllWebContents().find((one) => one.getURL().endsWith(path!))!.executeJavaScript(code!, true), [path, code])
/** Whose page main last gave the keys to. A window behind another has none, so it's what was asked for that counts. */
const keyboard = () => h.app.evaluate(() => (globalThis as any).keysTo as string)
/** A real press, which the pop-up blocker counts. */
const press = (path: string, selector: string) =>
  h.app.evaluate(async ({ webContents }, [path, selector]) => {
    const contents = webContents.getAllWebContents().find((one) => one.getURL().endsWith(path!))!
    const { x, y } = await contents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)
    for (const type of ['mouseDown', 'mouseUp'] as const) contents.sendInputEvent({ type, x: Math.round(x + 6), y: Math.round(y + 6), button: 'left', clickCount: 1 })
  }, [path, selector])

test('the panel’s name opens a menu that puts Claude or ChatGPT in its place, and back', async () => {
  await toggle()
  await expect(own()).toBeVisible()
  await choose('Assistant', /Claude/)
  await expect(panel('Claude')).toBeVisible()
  await expect(own()).toHaveCount(0)
  // Its page fills the panel under the header.
  const box = (await panel('Claude').boundingBox())!
  await expect.poll(() => view('/claude')).toMatchObject({ x: Math.round(box.x), width: Math.round(box.width), shown: true })
  expect((await view('/claude'))!.y).toBeGreaterThan(box.y + 40)

  // Closed and opened again it's the same page, with what was typed.
  await run('/claude', `document.querySelector('#box').value = 'half a question'`)
  await panel('Claude').getByRole('button', { name: 'Close assistant' }).click()
  await expect(panel('Claude')).toHaveCount(0)
  await expect.poll(async () => (await view('/claude'))?.shown).toBe(false)
  await toggle()
  await expect(panel('Claude')).toBeVisible()
  await expect.poll(async () => (await view('/claude'))?.shown).toBe(true)
  expect(await run('/claude', `document.querySelector('#box').value`)).toBe('half a question')

  // Another takes its place, and the one before is unloaded.
  await choose('Claude', /ChatGPT/)
  await expect(panel('ChatGPT')).toBeVisible()
  await expect.poll(async () => (await view('/chatgpt'))?.shown).toBe(true)
  await expect.poll(() => view('/claude')).toBeNull()
  await choose('ChatGPT', /scTerra/)
  await expect(own()).toBeVisible()
  await expect.poll(() => view('/chatgpt')).toBeNull()
})

test('signing in opens a window that reports back to the panel, and links open as tabs', async () => {
  await setSetting(h, { assistantSite: 'claude' })
  await toggle()
  await expect.poll(async () => (await view('/claude'))?.shown).toBe(true)
  await press('/claude', '#sign-in')
  await expect(activeTab(h)).toContainText('Sign in')
  await press('/sign-in', 'button')
  await expect.poll(() => run('/claude', `document.querySelector('#who').textContent`)).toBe('signed in')
  // It closed itself, and the page it was opened over is back.
  await expect(h.chrome.getByRole('tab')).toHaveCount(1)
  await expect(activeTab(h)).toContainText('Page')
  await press('/claude', '#docs')
  await expect(activeTab(h)).toContainText('Docs')
  await expect(panel('Claude')).toBeVisible()
})

test('a question for scTerra’s own assistant brings it back until the panel closes', async () => {
  await setSetting(h, { assistantSite: 'claude' })
  await h.app.evaluate(({ webContents }) => {
    const proto = Object.getPrototypeOf(webContents.getAllWebContents()[0]!)
    const focus = proto.focus
    proto.focus = function (this: Electron.WebContents) {
      ;(globalThis as any).keysTo = this.getURL()
      return focus.call(this)
    }
  })
  await toggle()
  await expect(panel('Claude')).toBeVisible()
  await h.app.evaluate(() => (globalThis as any).scbActions.askAssistant({ text: '', selection: 'Words to ask about.', includePage: true }))
  await expect(own()).toBeVisible()
  await expect(panel('Claude')).toHaveCount(0)
  await expect.poll(async () => (await view('/claude'))?.shown).toBe(false)
  await expect.poll(keyboard).toContain('index.html')
  await toggle()
  await toggle()
  await expect(panel('Claude')).toBeVisible()
  await expect.poll(keyboard).toContain('/claude')
  // Closed, the keys are the page's again.
  await toggle()
  await expect.poll(keyboard).toContain('/page')
  // Chosen in Settings instead, the site is let go as well.
  await setSetting(h, { assistantSite: 'scterra' })
  await expect.poll(() => view('/claude')).toBeNull()
})

test('a site that crashes says so, with a way to open it again', async () => {
  await setSetting(h, { assistantSite: 'claude' })
  await toggle()
  await expect.poll(async () => (await view('/claude'))?.shown).toBe(true)
  await h.app.evaluate(({ webContents }) => webContents.getAllWebContents().find((one) => one.getURL().endsWith('/claude'))!.forcefullyCrashRenderer())
  await panel('Claude').getByRole('button', { name: 'Open it again' }).click()
  await expect.poll(async () => (await view('/claude'))?.shown).toBe(true)
})

test('Google’s sign-in page is told what scTerra is, in the panel as in a tab', async () => {
  await h.close()
  const { port } = new URL(site.url('/'))
  h = await launch(undefined, ['--host-resolver-rules=MAP signin.test 127.0.0.1'], { SCB_SIGN_IN_HOST: 'signin.test', SCB_CHAT_SITE_CHATGPT: `http://signin.test:${port}/chatgpt` })
  await setSetting(h, { httpsOnly: false, assistantSite: 'chatgpt' })
  await toggle()
  await expect.poll(async () => (await view('/chatgpt'))?.shown).toBe(true)
  await expect.poll(() => run('/chatgpt', 'navigator.userAgent')).toContain('Electron/')
  // Nothing of scTerra's own is there for the page.
  expect(await run('/chatgpt', 'typeof window.scbInternal')).toBe('undefined')
})
