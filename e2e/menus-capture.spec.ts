import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, serveSite, setSetting, shortcut, titled, type Harness, type Site } from './app'

/**
 * Pictures of every popup and menu scTerra draws, light and dark, and the native menus written out
 * as text (the system draws those, so they can't be pictured). Only run by hand:
 * SCB_MENUS_OUT=<folder> e2e/hidden.sh e2e/menus-capture.spec.ts
 */
test.skip(!process.env.SCB_MENUS_OUT, 'Run by hand with SCB_MENUS_OUT=<folder>')
const OUT = process.env.SCB_MENUS_OUT ?? join(tmpdir(), 'scb-menus')
if (process.env.SCB_MENUS_OUT) mkdirSync(OUT, { recursive: true })
let h: Harness
let site: Site | null = null
let mock: AiMock | null = null
test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  site = null
  if (mock) {
    mock.server.closeAllConnections()
    mock.server.close()
    mock = null
  }
})
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const size = (w: number, ht: number) => h.app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0]!.setSize(a!, b!), [w, ht])
const escape = async () => {
  const overlay = await h.overlay()
  await overlay.keyboard.press('Escape').catch(() => undefined)
  await h.chrome.keyboard.press('Escape').catch(() => undefined)
  await wait(300)
}
async function shotOverlay(name: string) {
  await wait(500)
  const overlay = await h.overlay()
  await overlay.screenshot({ path: join(OUT, `${name}.png`) }).catch((e: Error) => writeFileSync(join(OUT, `${name}.error.txt`), e.message))
}
const shot = async (page: Page, name: string) => (await wait(400), page.screenshot({ path: join(OUT, `${name}.png`) }))

test('popups the browser draws', async () => {
  test.setTimeout(180_000)
  h = await launch()
  site = await serveSite({ '/': titled('Example page', '<p><a href="/b">A link to the second page</a></p><p>Some words to pick.</p>'), '/b': titled('Second page'), '/c': titled('Third page') })
  await size(1320, 860)
  await go(h, site.url('/'))
  await h.app.evaluate(() => (globalThis as any).scbTabs.create())
  await go(h, site.url('/b'))
  await h.app.evaluate(() => (globalThis as any).scbTabs.create())
  await go(h, site.url('/c'))
  for (const theme of ['light', 'dark'] as const) {
    await setSetting(h, { theme })
    await wait(600)
    await h.chrome.screenshot({ path: join(OUT, `chrome-${theme}.png`) })
    await shortcut(h, 'K')
    await shotOverlay(`palette-${theme}`)
    await escape()
    await shortcut(h, 'E', ['control', 'shift'])
    await shotOverlay(`tabsearch-${theme}`)
    await escape()
    const omnibox = h.chrome.getByRole('combobox', { name: 'Search or enter address' })
    await omnibox.click()
    await omnibox.fill('exam')
    await shotOverlay(`omnibox-${theme}`)
    await omnibox.press('Escape')
    await omnibox.press('Escape')
    await wait(300)
    await h.chrome.getByRole('button', { name: 'Site controls' }).click()
    await shotOverlay(`padlock-${theme}`)
    await escape()
    await shortcut(h, 'D')
    await shotOverlay(`bookmark-${theme}`)
    await escape()
    await h.chrome.getByRole('button', { name: 'Clean up tabs' }).click().catch(() => undefined)
    await shotOverlay(`cleanup-${theme}`)
    await escape()
    await h.chrome.getByRole('button', { name: 'New workspace' }).click().catch(() => undefined)
    await shotOverlay(`workspace-${theme}`)
    await escape()
    await h.chrome.getByRole('button', { name: 'Extensions' }).click().catch(() => undefined)
    await shotOverlay(`extensions-${theme}`)
    await escape()
  }
  await setSetting(h, { theme: 'light' })
  const tab = h.chrome.getByRole('tab', { name: /Second page/ })
  await tab.hover()
  await tab.getByRole('button', { name: 'Close tab' }).click()
  await shotOverlay('toast-light')
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await wait(800)
  await h.chrome.screenshot({ path: join(OUT, 'side-assistant-light.png') })
  await setSetting(h, { verticalTabs: false })
  await wait(600)
  await h.chrome.screenshot({ path: join(OUT, 'chrome-toptabs-light.png') })
})

test('popups that need a site or a download, from sample state', async () => {
  h = await launch()
  await h.overlay()
  const area = { x: 0, y: 0, width: 1400, height: 1120 }
  const rows = [
    { id: 1, kind: 'item', label: 'Open link in new tab', enabled: true },
    { id: 2, kind: 'item', label: 'Copy link', enabled: true, accelerator: 'Ctrl+C' },
    { id: 3, kind: 'separator', label: '', enabled: true },
    { id: 4, kind: 'checkbox', label: 'Mute site', enabled: true, checked: true },
    { id: 5, kind: 'item', label: 'Send to phone', enabled: false },
    { id: 6, kind: 'item', label: 'Balanced', hint: 'The right one for most questions', enabled: true },
    { id: 7, kind: 'submenu', label: 'This site', enabled: true, rows: [] }
  ]
  const download = (id: string, filename: string, state: string, receivedBytes: number) => ({ id, filename, state, receivedBytes, url: 'https://example.com/' + filename, path: '/tmp/' + filename, totalBytes: 4_000_000, startedAt: 1, speed: 900_000 })
  const state = {
    omnibox: null,
    tooltip: { anchor: { x: 20, y: 900, width: 200, height: 36 }, label: 'Getting started with the API, a guide', detail: 'docs.example.com · 84 MB memory', placement: 'right' },
    permission: { prompt: { requestId: 1, origin: 'https://maps.example.com', permissions: ['location'] }, x: 12, y: 12 },
    passwordPrompt: { host: 'mail.example.com', username: 'sam@example.com', update: false, needs: null, x: 430, y: 20 },
    auth: { requestId: 2, host: 'files.example.com', realm: 'Members only', insecure: true, x: 850, y: 20 },
    appLink: { url: 'mailto:sam@example.com', scheme: 'mailto', appName: 'your mail app', host: 'news.example.com', x: 20, y: 190 },
    passwordSuggest: { host: 'example.com', logins: [{ id: 'a', username: 'sam@example.com' }, { id: 'b', username: 'sam' }], locked: false, generate: true, x: 440, y: 180, width: 340 },
    downloads: { items: [download('a', 'holiday-plan.pdf', 'progressing', 1_600_000), download('b', 'budget.xlsx', 'completed', 4_000_000), download('c', 'photos.zip', 'interrupted', 900_000)], x: 20, y: 400 },
    extensionsPopup: { rows: [{ id: 'a', name: 'Dark reader', icon: null, pinned: true, hasAction: true }, { id: 'b', name: 'Grammar helper', icon: null, pinned: false, hasAction: true }], height: 186, x: 850, y: 380 },
    cleanup: { rows: [{ id: 1, title: 'Morning news', url: 'https://news.example.com', reason: 'Open twice' }, { id: 2, title: 'Running shoes, size 10', url: 'https://shop.example.com', reason: 'A week unused' }], x: 440, y: 420 },
    extensionFrame: { x: 1100, y: 600, width: 220, height: 160 },
    linkPreview: { backdrop: { x: 440, y: 800, width: 900, height: 300 }, card: { x: 480, y: 830, width: 820, height: 240 }, title: 'How bridges are built', url: 'https://video.example.com', loading: false },
    menu: { x: 40, y: 740, rows, area, key: 9 },
    palette: null, tabSearch: null, accent: 'teal', performance: false, toast: null, bookmarkEditor: null, workspaceEditor: null, siteControls: null
  }
  for (const theme of ['light', 'dark'] as const) {
    await setSetting(h, { theme })
    await h.app.evaluate(({ BrowserWindow }, [bounds, payload]) => {
      const window = BrowserWindow.getAllWindows()[0]!
      const view = window.contentView.children.find((child) => (child as any).webContents?.getURL().includes('overlay.html')) as any
      window.setSize(1400, 1130)
      view.setBounds(bounds)
      view.setVisible(true)
      // The popups' own closing (they lose the keys at once here) would have the browser clear them, so its updates stop.
      const contents = view.webContents
      contents.samples ??= contents.send.bind(contents)
      contents.send = (channel: string, ...args: unknown[]) => channel !== 'overlay:state' && contents.samples(channel, ...args)
      contents.samples('overlay:state', payload)
    }, [area, { state, origin: { x: 0, y: 0 } }] as any)
    await shotOverlay(`sample-popups-${theme}`)
  }
})

test('native menus, as text', async () => {
  test.setTimeout(120_000)
  h = await launch()
  site = await serveSite({ '/': titled('Example page', '<p><a href="/b">A link</a></p><p id="w">Some words</p><input aria-label="Field">'), '/b': titled('Second page') })
  await go(h, site.url('/'))
  await h.app.evaluate(({ Menu }) => {
    const g = globalThis as any
    g.menus = []
    const original = Menu.buildFromTemplate
    const plain = (items: any[]): any[] => items.map((item) => ({ label: item.label, role: item.role, type: item.type, checked: item.checked, enabled: item.enabled, accelerator: item.accelerator, submenu: Array.isArray(item.submenu) ? plain(item.submenu) : undefined }))
    Menu.buildFromTemplate = (template: any[]) => {
      g.menus.push(plain(template))
      const menu = original.call(Menu, template)
      menu.popup = () => undefined
      return menu
    }
  })
  const take = async (name: string) => {
    const menus = await h.app.evaluate(() => {
      const g = globalThis as any
      const taken = g.menus
      g.menus = []
      return taken
    })
    const outline = (items: any[], depth = 0): string =>
      items.map((item) => (item.type === 'separator' ? `${'  '.repeat(depth)}────` : `${'  '.repeat(depth)}${item.type === 'checkbox' || item.type === 'radio' ? (item.checked ? '[x] ' : '[ ] ') : ''}${item.label ?? item.role}${item.accelerator ? `    ${item.accelerator}` : ''}${item.enabled === false ? '   (off)' : ''}${item.submenu ? `\n${outline(item.submenu, depth + 1)}` : ''}`)).join('\n')
    writeFileSync(join(OUT, `menu-${name}.txt`), menus.map((menu: any[]) => outline(menu)).join('\n\n======\n\n'))
  }
  await h.chrome.getByRole('button', { name: 'Menu' }).click()
  await wait(400)
  await take('more')
  await h.chrome.getByRole('tab').first().click({ button: 'right' })
  await wait(400)
  await take('tab')
  const params = (extra: object) => ({ x: 20, y: 20, frame: null, linkURL: '', linkText: '', pageURL: site!.url('/'), frameURL: '', srcURL: '', mediaType: 'none', hasImageContents: false, isEditable: false, selectionText: '', titleText: '', altText: '', suggestedFilename: '', selectionRect: { x: 0, y: 0, width: 0, height: 0 }, selectionStartOffset: 0, referrerPolicy: {}, misspelledWord: '', dictionarySuggestions: [], frameCharset: '', inputFieldType: 'none', menuSourceType: 'mouse', mediaFlags: {}, editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: true, canPaste: true, canDelete: false, canSelectAll: true, canEditRichly: false }, ...extra })
  for (const [name, extra] of [
    ['page', {}],
    ['link', { linkURL: site.url('/b'), linkText: 'A link' }],
    ['selection', { selectionText: 'Some words' }],
    ['field', { isEditable: true, inputFieldType: 'plainText' }],
    ['image', { mediaType: 'image', srcURL: site.url('/i.png'), hasImageContents: true }]
  ] as const) {
    await h.app.evaluate(({ webContents }, p) => {
      const contents = webContents.getAllWebContents().find((c) => c.getURL().startsWith(p.pageURL))!
      contents.emit('context-menu', { preventDefault: () => undefined }, p)
    }, params(extra))
    await wait(300)
    await take(`context-${name}`)
  }
  await h.chrome.getByRole('button', { name: 'Profiles' }).click().catch(() => undefined)
  await wait(300)
  await take('profiles')
})

test('menus inside scTerra’s pages', async () => {
  test.setTimeout(180_000)
  h = await launch()
  mock = await startAiMock()
  await size(1400, 900)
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
  await shot(ai, 'page-ai-light')

  await go(h, 'sc://newtab')
  const newtab = await h.page('sc://newtab')
  await wait(800)
  await shot(newtab, 'newtab-light')
  await newtab.getByRole('button', { name: /Customise/ }).click().catch(() => undefined)
  await shot(newtab, 'newtab-customise-light')
  await newtab.keyboard.press('Escape')
  await newtab.getByRole('button', { name: /^Briefs/ }).click().catch(() => undefined)
  await shot(newtab, 'newtab-briefs-light')
  await newtab.keyboard.press('Escape')

  await go(h, 'sc://assistant')
  const chat = await h.page('sc://assistant')
  await wait(800)
  await chat.getByRole('button', { name: 'Add to the message' }).click().catch(() => undefined)
  await shot(chat, 'chat-add-menu-light')
  await chat.getByRole('menuitem', { name: /^Report/ }).click().catch(() => undefined)
  await shot(chat, 'chat-report-gallery-light')
  await chat.keyboard.press('Escape')
  await chat.getByRole('button', { name: 'Add to the message' }).click().catch(() => undefined)
  await chat.getByRole('menuitem', { name: /^Tabs/ }).click().catch(() => undefined)
  await shot(chat, 'chat-tabs-picker-light')
  await chat.keyboard.press('Escape')

  const folder = mkdtempSync(join(tmpdir(), 'scb-menus-'))
  writeFileSync(join(folder, 'a.txt'), 'one\n')
  await setSetting(h, { coderFolder: folder, coderMode: 'ask', coderNotify: false })
  await go(h, 'sc://assistant/?mode=code')
  const code = await h.page('sc://assistant')
  await code.getByText(/What should we do in/).waitFor()
  for (const theme of ['light', 'dark'] as const) {
    await setSetting(h, { theme })
    await wait(600)
    await code.getByRole('button', { name: 'More', exact: true }).click()
    await shot(code, `code-more-${theme}`)
    await code.keyboard.press('Escape')
    await code.getByRole('button', { name: 'Add to the message' }).click()
    await shot(code, `code-plus-${theme}`)
    await code.keyboard.press('Escape')
    await code.getByRole('button', { name: /^Changes: / }).click()
    await shot(code, `code-mode-${theme}`)
    await code.keyboard.press('Escape')
    await code.getByRole('button', { name: 'mock-model', exact: true }).click()
    await shot(code, `code-model-${theme}`)
    await code.keyboard.press('Escape')
    await code.getByRole('button', { name: /^Thinking: / }).click()
    await shot(code, `code-thinking-${theme}`)
    await code.keyboard.press('Escape')
    await code.getByRole('textbox', { name: 'Describe a change' }).fill('/')
    await shot(code, `code-slash-${theme}`)
    await code.getByRole('textbox', { name: 'Describe a change' }).fill('')
    await code.keyboard.press('Control+Shift+P')
    await shot(code, `code-palette-${theme}`)
    await code.keyboard.press('Escape')
    await code.getByRole('button', { name: 'More', exact: true }).click()
    await code.getByRole('menuitem', { name: /All sessions/ }).click()
    await shot(code, `code-board-${theme}`)
    await code.getByRole('button', { name: 'Close the board' }).click()
  }
  await setSetting(h, { theme: 'light' })
  await go(h, 'sc://briefs')
  const briefs = await h.page('sc://briefs')
  await briefs.getByRole('button', { name: 'New brief' }).click().catch(() => undefined)
  await shot(briefs, 'briefs-new-light')
})

test('menus scTerra draws in place of the system’s', async () => {
  test.setTimeout(180_000)
  h = await launch()
  site = await serveSite({ '/': titled('Example page', '<p id="w" style="font-size:20px">Some words to pick.</p><p><a href="/b">A link</a></p>'), '/b': titled('Second page') })
  await size(1320, 860)
  await go(h, site.url('/'))
  const page = await h.page(site.url('/'))
  const overlay = await h.overlay()
  /** The window as it looks: the browser's UI, the page in its place, and the overlay over both. */
  const snap = async (name: string) => {
    await wait(350)
    const rect = await h.app.evaluate(({ BaseWindow, WebContentsView }, url) => {
      const find = (view: Electron.View, x: number, y: number): { x: number; y: number; width: number; height: number } | null => {
        for (const child of view.children) {
          const b = child.getBounds()
          if (child instanceof WebContentsView && child.webContents.getURL().startsWith(url) && child.getVisible()) return { x: x + b.x, y: y + b.y, width: b.width, height: b.height }
          const inner = find(child, x + b.x, y + b.y)
          if (inner) return inner
        }
        return null
      }
      return find(BaseWindow.getAllWindows()[0]!.contentView, 0, 0)
    }, site!.url('/'))
    await h.chrome.screenshot({ path: join(OUT, `${name}.chrome.png`) })
    await page.screenshot({ path: join(OUT, `${name}.page.png`) })
    await overlay.screenshot({ path: join(OUT, `${name}.overlay.png`), omitBackground: true })
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify(rect))
  }
  const close = async () => {
    await overlay.keyboard.press('Escape').catch(() => undefined)
    await overlay.keyboard.press('Escape').catch(() => undefined)
    await wait(250)
  }
  for (const theme of ['light', 'dark'] as const) {
    await setSetting(h, { theme })
    await wait(600)
    await h.chrome.getByRole('button', { name: 'Menu' }).click()
    await wait(300)
    await snap(`themed-more-${theme}`)
    await close()
    await h.chrome.getByRole('tab').first().click({ button: 'right' })
    await wait(300)
    await snap(`themed-tab-${theme}`)
    await close()
    await page.locator('a').click({ button: 'right' })
    await wait(300)
    await snap(`themed-link-${theme}`)
    await close()
    await page.evaluate(() => {
      const range = document.createRange()
      range.selectNodeContents(document.getElementById('w')!)
      getSelection()!.removeAllRanges()
      getSelection()!.addRange(range)
    })
    await page.locator('#w').click({ button: 'right' })
    await overlay.getByRole('menuitem', { name: 'Ask AI' }).hover()
    await wait(500)
    await snap(`themed-selection-${theme}`)
    await close()
  }
})

/** The browser's other menus, each opened over the window as it would be, and the ones inside pages nothing above reaches. */
test('the rest of the menus', async () => {
  test.setTimeout(180_000)
  mock = await startAiMock()
  mock.capabilities = { tools: true, vision: true }
  site = await serveSite(Object.fromEntries([['/', 'Morning news'], ['/b', 'Second page'], ['/c', 'Third page'], ['/d', 'Fourth page']].map(([path, title]) => [path!, titled(title!, '<p>Some words to pick.</p>'.repeat(9))])))
  h = await launch(undefined, [], { SCTERRA_AI_URL: `${mock.url}/v1` })
  await size(1320, 860)
  const invoke = (channel: string, ...args: unknown[]) => h.chrome.evaluate(([name, rest]) => void window.scb.invoke(name as string, ...(rest as unknown[])), [channel, args] as const)
  await invoke('ai:enable-hosted')
  await go(h, site.url('/'))
  for (const path of ['/b', '/c', '/d']) await h.app.evaluate((_, url) => (globalThis as any).scbTabs.create(url, { activate: false }), site.url(path))
  await wait(700)
  const ids = await h.app.evaluate(() => (globalThis as any).scbTabs.snapshot().tabs.map((tab: { id: number }) => tab.id)) as number[]
  await invoke('tabs:set-group', ids[1], 'Research')
  await invoke('tabs:set-group', ids[2], 'Research')
  await h.app.evaluate((_, id) => { const { scbTabs } = globalThis as any; scbTabs.close(id) }, ids[3]!)
  await invoke('bookmarks:toggle', site.url('/'), 'Morning news')
  await setSetting(h, { saveChats: true, sidebarSites: [{ url: site.url('/b'), title: 'Second page' }] })
  await wait(500)
  const overlay = await h.overlay()
  const picture = async (name: string, page: Page | null) => {
    await wait(450)
    const rect = await h.app.evaluate(() => (globalThis as any).scbTabs.page)
    await h.chrome.screenshot({ path: join(OUT, `${name}.chrome.png`) })
    await (page ?? h.chrome).screenshot({ path: join(OUT, `${name}.page.png`) })
    await overlay.screenshot({ path: join(OUT, `${name}.overlay.png`), omitBackground: true })
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify(page ? rect : null))
  }
  const news = await h.page(site.url('/'))
  const close = async () => {
    for (let i = 0; i < 2; i++) await overlay.keyboard.press('Escape').catch(() => undefined)
    await wait(250)
  }
  const bookmark = await h.app.evaluate(() => (globalThis as any).scbCore.services.bookmarks.list()[0]?.id)
  for (const [name, channel, ...args] of [
    ['page', '', 0],
    ['tab', 'tabs:context-menu', ids[0]],
    ['group', 'tabs:group-menu', 'Research'],
    ['picked', 'tabs:selection-menu', [ids[0], ids[1], ids[2]]],
    ['address', 'omnibox:context-menu'],
    ['bookmark', 'bookmarks:context-menu', bookmark],
    ['vpn', 'vpn:menu', 420, 60],
    ['study', 'study:menu', 420, 60],
    ['style', 'ai:style-menu', 420, 60],
    ['reader', 'reader:menu', 420, 60],
    ['media', 'media:menu', ids[0], 420, 60],
    ['sidebar-site', 'sidebar-sites:menu', site.url('/b'), 420, 60],
    ['profiles', 'profiles:menu', 420, 60]
  ] as [string, string, ...unknown[]][]) {
    if (channel) await invoke(channel, ...args)
    else await news.locator('p').nth(6).click({ button: 'right' })
    await picture(`rest-${name}`, news)
    await close()
  }
  await h.chrome.getByRole('button', { name: 'Menu' }).click()
  await picture('rest-more', news)
  await close()

  // In the assistant, with a project and a reply to have menus on.
  await go(h, 'sc://assistant')
  const chat = await h.page('sc://assistant')
  await chat.evaluate(() => (window as any).scbInternal.invoke('projects:save', { name: 'Trip', instructions: '' }).catch(() => undefined))
  const box = chat.getByRole('textbox', { name: 'Message the assistant' })
  mock.queue.push('Here’s a report.\n\n```scterra-report\n' + JSON.stringify({ title: 'Coastal stations', summary: 'Which are still reporting.', theme: 'clean', blocks: [{ type: 'heading', level: 2, text: 'What we found' }, { type: 'paragraph', text: 'Most of it works.' }, { type: 'quiz', items: [{ question: 'How many?', answer: '42' }] }, { type: 'heading', level: 2, text: 'What to do next' }, { type: 'paragraph', text: 'Heat the sensors.' }] }) + '\n```')
  await box.fill('Report on our stations')
  await box.press('Enter')
  await chat.getByText('Heat the sensors.').waitFor()
  await wait(600)
  const open = async (name: string, button: ReturnType<Page['getByRole']>) => {
    await button.click({ timeout: 4000 }).catch((e: Error) => writeFileSync(join(OUT, `rest-chat-${name}.error.txt`), e.message))
    await shot(chat, `rest-chat-${name}`)
    await chat.keyboard.press('Escape')
    await wait(150)
  }
  await open('download', chat.getByRole('button', { name: 'Download', exact: true }))
  await open('report-more', chat.getByRole('button', { name: 'More report actions' }))
  await open('sections', chat.getByRole('button', { name: 'Sections' }))
  await chat.getByRole('button', { name: /^Close( report)?$/ }).first().click({ timeout: 3000 }).catch(() => undefined)
  await wait(300)
  await open('title', chat.getByRole('button', { name: /^Report on our stations/ }).last())
  await open('permission', chat.getByRole('button', { name: /^Permissions: / }))
  await open('thinking', chat.getByRole('button', { name: /^Thinking: / }))
  await open('model', chat.getByTitle('The model chats use'))
  await open('retry', chat.getByRole('button', { name: 'Try again with another model' }))
  await chat.getByText('Report on our stations').first().hover()
  await open('row', chat.getByRole('button', { name: 'Chat options' }).first())
})
