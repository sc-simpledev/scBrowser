import { writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { LOOK_PRESETS } from '../packages/shared/src/design'
import { activeTab, go, launch, newProfile, omnibox, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** What the debugging before 1.3.0 found in the browser itself: its toolbar, tabs, address bar, menus and popups. */

let h: Harness
let site: Site
let slow: Server | null = null

test.beforeAll(async () => {
  site = await serveSite({
    '/alpha': titled('Alpha', '<p>Words to read.</p><a id="link" href="/beta">Beta</a>'),
    '/beta': titled('Beta'),
    '/where': titled('Where', '<script>navigator.geolocation.getCurrentPosition(() => undefined, () => undefined)</script>'),
    '/meeting': titled('Meeting', '<a id="app" href="zzscb://x">Open</a>')
  })
})
test.afterAll(() => site.server.close())
test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  slow?.close()
  slow = null
})

async function open(flags: string[] = [], settings: Record<string, unknown> = {}) {
  const profile = newProfile()
  writeFileSync(join(profile, 'flags.json'), JSON.stringify(flags))
  h = await launch(profile)
  await setSetting(h, settings)
}
const look = (id: string, more: Record<string, unknown> = {}) => setSetting(h, { ...LOOK_PRESETS.find((one) => one.id === id)!.look, ...more })
const invoke = (channel: string, ...args: unknown[]) => h.chrome.evaluate(([name, rest]) => window.scb.invoke(name, ...rest), [channel, args] as const)
const button = (name: string | RegExp) => h.chrome.getByRole('button', { name, exact: true }).first()
const size = (width: number, height: number) => h.app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]!.setSize(to[0]!, to[1]!), [width, height])
const css = (at: Locator, property: string) => at.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property)
async function visit(path: string, title: string): Promise<Page> {
  await go(h, site.url(path))
  await expect(activeTab(h)).toContainText(title)
  return h.page(path)
}
/** The address of the page with the keyboard, `toolbar` or `popup` for scTerra's own, or `nothing`. */
const keys = () =>
  h.app.evaluate(async ({ BrowserWindow, webContents }) => {
    // Another test's window can have come in front, and then nothing here has them.
    const window = BrowserWindow.getAllWindows()[0]!
    if (!window.isFocused()) {
      window.focus()
      await new Promise((done) => setTimeout(done, 60))
    }
    const url = webContents.getFocusedWebContents()?.getURL() ?? 'nothing'
    return url.includes('renderer/index.html') ? 'toolbar' : url.includes('overlay.html') ? 'popup' : url
  })

test('a look reaches every control: the star, the timer, switched-on buttons, and flags', async () => {
  await open(['typewriter'], { sidebarTimer: true, bookmarksBar: 'always' })
  await visit('/alpha', 'Alpha')
  await look('pebble')
  await expect(h.chrome.locator('html')).toHaveAttribute('data-icons', 'two-tone')
  // Filled is what says a page is bookmarked, and two-tone fills every star a little.
  const star = button(/bookmark/i).locator('svg')
  await invoke('bookmarks:toggle', site.url('/alpha'), 'Alpha')
  await expect(button('Edit bookmark')).toBeVisible()
  await expect.poll(() => star.evaluate((icon) => getComputedStyle(icon).fill === getComputedStyle(icon).color)).toBe(true)
  // The flag was turned on after the font was picked.
  expect(await css(h.chrome.locator('body'), 'font-family')).toMatch(/courier|mono/i)
  // With the tint on, the soft accent is the frame's own colour.
  await invoke('tabs:open-in-background', site.url('/beta'))
  await button('Split view').dispatchEvent('click')
  const on = button('End split view')
  await expect(on).toHaveAttribute('aria-pressed', 'true')
  const [soft, frame] = await h.chrome.evaluate(() =>
    ['--sc-accent-soft', '--sc-frame'].map((token) => {
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.background = `var(${token})`
      const colour = getComputedStyle(probe).backgroundColor
      probe.remove()
      return colour
    })
  )
  expect(soft).not.toBe(frame)
  await expect.poll(() => css(on, 'background-color')).toBe(soft)
  // Outlined buttons, on the ones in the sidebar and the padlock's panel too.
  await look('console')
  const outlined = (at: Locator) => expect.poll(() => css(at, 'box-shadow')).toContain('inset')
  await outlined(h.chrome.getByRole('button', { name: /Start Focus/ }))
  await button('Site controls').click()
  const overlay = await h.overlay()
  await outlined(overlay.getByRole('button', { name: 'Zoom in' }))
  // The longest font name, beside the picker's arrow, in the widest letters.
  const cut = await overlay.getByRole('combobox', { name: 'Font on this site' }).evaluate((select: HTMLSelectElement) => {
    const style = getComputedStyle(select)
    const context = document.createElement('canvas').getContext('2d')!
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const words = Math.max(...[...select.options].map((option) => context.measureText(option.text).width))
    return words - (select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
  })
  expect(cut).toBeLessThanOrEqual(0)
})

test('a font picked at sc://design is ready for the first menu, and the bookmarks bar makes room as one arrives', async () => {
  await open([], { bookmarksBar: 'always' })
  await size(1700, 700)
  for (let n = 0; n < 9; n++) await invoke('bookmarks:toggle', `https://site${n}.example/`, `Something to read ${n}`)
  const bar = h.chrome.getByRole('toolbar', { name: 'Bookmarks' })
  const more = bar.getByRole('button', { name: /more/i })
  /** Just wide enough for them all, with nothing to spare. */
  const right = () => bar.getByRole('button', { name: /Something to read 8/ }).evaluate((element) => element.getBoundingClientRect().right)
  await size(Math.ceil(await right()) + 60, 700)
  await expect(more).toHaveCount(0)
  // Nothing is drawn again as a font arrives, once the window has settled: the words only get wider.
  await h.chrome.waitForTimeout(800)
  await bar.evaluate((element) => void (element.style.letterSpacing = '2px'))
  await expect(more).toBeVisible()
  await setSetting(h, { uiFont: 'mono' })
  const overlay = await h.overlay()
  await expect.poll(() => overlay.evaluate(() => [...document.fonts].some((font) => /mono/i.test(font.family) && font.status === 'loaded'))).toBe(true)
})

test('a new window starts in the colours the last one was drawn in, not in scTerra’s usual ones', async () => {
  await open()
  const colour = () => h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBackgroundColor())
  const usual = await colour()
  await look('pebble')
  await expect.poll(colour).not.toBe(usual)
  await h.chrome.waitForTimeout(300)
  const drawn = await colour()
  await h.app.evaluate(({ app }) => {
    // Before its page has had the chance to say what it draws.
    app.once('browser-window-created', (_event, window) => setImmediate(() => Object.assign(globalThis, { first: window.getBackgroundColor() })))
    ;(globalThis as any).scbActions.openWindow()
  })
  await expect.poll(() => h.app.evaluate(() => (globalThis as any).first)).toBe(drawn)
})

test('nothing gives the window somewhere to scroll to', async () => {
  await open()
  await look('aurora')
  const moved = await h.chrome.evaluate(() =>
    [document.scrollingElement!, document.body, document.querySelector('#root')!].map((element) => {
      element.scrollLeft = 40
      return element.scrollLeft
    })
  )
  expect(moved).toEqual([0, 0, 0])
})

for (const [name, flags, tabLayout] of [
  ['down the side', [], 'vertical'],
  ['across the top', [], 'horizontal'],
  ['in the new sidebar', ['new-sidebar'], 'vertical'],
  ['in the new topbar', ['new-topbar'], 'horizontal']
] as const)
  test(`the tabs ${name} are reached with the arrow keys, opened with Enter and closed with Delete`, async () => {
    await open([...flags], { tabLayout })
    await visit('/alpha', 'Alpha')
    for (const path of ['/beta', '/alpha']) await invoke('tabs:create', site.url(path))
    const tabs = h.chrome.getByRole('tab')
    await expect(tabs).toHaveCount(3)
    await expect(tabs.nth(1)).toContainText('Beta')
    const [on, back] = tabLayout === 'vertical' ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft']
    // One stop for them all, at the one that's open.
    await expect(tabs.nth(2)).toHaveAttribute('tabindex', '0')
    await expect(tabs.nth(1)).toHaveAttribute('tabindex', '-1')
    await tabs.nth(2).focus()
    await h.chrome.keyboard.press(back!)
    await expect(tabs.nth(1)).toBeFocused()
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true')
    await h.chrome.keyboard.press('Enter')
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    await tabs.nth(1).focus()
    await h.chrome.keyboard.press('Home')
    await expect(tabs.nth(0)).toBeFocused()
    await h.chrome.keyboard.press('Delete')
    await expect(tabs).toHaveCount(2)
    await expect(tabs.nth(0)).toContainText('Beta')
    await expect(tabs.nth(0)).toBeFocused()
    await h.chrome.keyboard.press(on!)
    await expect(tabs.nth(1)).toBeFocused()
  })

test('a menu asked for from the keyboard opens at what it’s for', async () => {
  await open()
  await visit('/alpha', 'Alpha')
  await h.app.evaluate(({ screen }) => void (screen.getCursorScreenPoint = () => ({ x: 900, y: 600 })))
  // What Shift F10 and the Menu key send, at the middle of what has the focus.
  const box = (await activeTab(h).boundingBox())!
  await activeTab(h).evaluate((tab, [x, y]) => tab.dispatchEvent(new MouseEvent('contextmenu', { button: 0, bubbles: true, cancelable: true, clientX: x, clientY: y })), [box.x + 20, box.y + 10])
  const menu = (await h.overlay()).getByRole('menu')
  await expect(menu).toBeVisible()
  const at = (await menu.boundingBox())!
  expect(Math.abs(at.x - box.x - 20)).toBeLessThan(6)
  expect(Math.abs(at.y - box.y - 10)).toBeLessThan(6)
})

test('popups fit a small window, clear of its own buttons', async () => {
  await open(['new-topbar'], { tabLayout: 'horizontal' })
  await visit('/alpha', 'Alpha')
  // The lists under the topbar are clear of the strip the window's buttons are in.
  await h.chrome.getByRole('toolbar', { name: 'Lists' }).getByRole('button', { name: 'Bookmarks' }).click()
  const overlay = await h.overlay()
  const list = overlay.getByTestId('lists-popup')
  await expect(list).toBeVisible()
  expect((await list.evaluate((element) => element.getBoundingClientRect().top)) + (await top())).toBeGreaterThan(44)
  await overlay.keyboard.press('Escape')
  await size(520, 400)
  await expect.poll(() => h.chrome.evaluate(() => innerWidth)).toBeLessThan(540)
  const inside = async (popup: Locator) => {
    await expect(popup).toBeVisible()
    const box = await popup.evaluate((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return { left, right: innerWidth - right, top, bottom: innerHeight - bottom }
    })
    for (const gap of Object.values(box)) expect(gap).toBeGreaterThanOrEqual(0)
  }
  await h.app.evaluate(() => (globalThis as any).scbActions.togglePalette())
  await inside(overlay.getByRole('dialog', { name: 'Command palette' }))
  await overlay.keyboard.press('Escape')
  await button('Menu').click()
  const menu = overlay.getByRole('menu')
  await inside(menu)
  expect(await menu.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThan(44)
})
/** Where the popups' view starts, down the window. */
const top = () =>
  h.app.evaluate(({ BrowserWindow }) => {
    const views = BrowserWindow.getAllWindows()[0]!.contentView.children as Electron.WebContentsView[]
    return views.find((view) => view.webContents?.getURL().includes('overlay.html'))!.getBounds().y
  })

test('the row a menu is on is the one the keys chose, with the pointer resting on another', async () => {
  await open()
  await size(900, 420)
  await button('Menu').click()
  const overlay = await h.overlay()
  const rows = overlay.getByRole('menuitem')
  await expect(rows.first()).toBeVisible()
  const box = (await rows.nth(3).boundingBox())!
  await overlay.mouse.move(box.x + 40, box.y + 8)
  await overlay.mouse.move(box.x + 44, box.y + 10)
  await expect(rows.nth(3)).toBeFocused()
  // The rows slide under the pointer as the keys go on past the menu's foot.
  const count = await rows.count()
  for (let n = 4; n < count; n++) {
    await overlay.keyboard.press('ArrowDown')
    await expect(rows.nth(n)).toBeFocused()
    await overlay.waitForTimeout(40)
    await expect(rows.nth(n)).toBeFocused()
  }
})

test('a toolbar button can be let go where the pointer has only just arrived', async () => {
  await open()
  const taken = await h.chrome.evaluate(async () => {
    const slot = (name: string) => document.querySelector(`[data-toolbar-slot="${name}"]`)!
    const data = new DataTransfer()
    slot('extensions').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: data }))
    await new Promise((done) => setTimeout(done, 100))
    const box = slot('split').getBoundingClientRect()
    const enter = new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.left + 2, clientY: box.top + 5 })
    slot('split').dispatchEvent(enter)
    slot('extensions').dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: data }))
    return enter.defaultPrevented
  })
  expect(taken).toBe(true)
})

test('the buttons in the address bar leave the address alone, and a page’s isn’t shown twice', async () => {
  await open()
  await visit('/alpha', 'Alpha')
  await button(/Turn off for this site/).click()
  await expect(button('Tracking protection is off here')).toBeVisible()
  await expect(omnibox(h)).not.toBeFocused()
  // Selected and then left, its words would show through the address drawn over them.
  await omnibox(h).focus()
  await omnibox(h).blur()
  expect(await omnibox(h).evaluate((input) => getComputedStyle(input, '::selection').color)).toMatch(/rgba\(.*, 0\)|transparent/)
  // Shift Tab reaches the magnifying glass on a website too, where it was the padlock again on the way.
  await omnibox(h).click()
  await omnibox(h).pressSequentially('boats')
  await h.chrome.keyboard.press('Shift+Tab')
  await expect(button('Search with something else')).toBeFocused()
  await h.chrome.keyboard.press('Enter')
  await expect((await h.overlay()).getByRole('menu')).toContainText('DuckDuckGo')
})

test('a press in the address bar selects it all again after one on the page', async () => {
  await open()
  await visit('/alpha', 'Alpha')
  // Playwright tells every page it has the keys, and this is about the toolbar losing them.
  const session = await h.app.context().newCDPSession(h.chrome)
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const has = () => h.chrome.evaluate(() => document.hasFocus())
  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.focus())
  await expect.poll(has).toBe(true)
  const box = (await omnibox(h).boundingBox())!
  const press = () => h.chrome.mouse.click(box.x + 60, box.y + box.height / 2)
  const selected = () => omnibox(h).evaluate((input: HTMLInputElement) => input.selectionEnd! - input.selectionStart! === input.value.length)
  await press()
  await expect.poll(selected).toBe(true)
  await h.app.evaluate(() => (globalThis as any).scbTabs.focusActive())
  await expect.poll(has).toBe(false)
  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.focus())
  await expect.poll(has).toBe(true)
  await press()
  await h.chrome.waitForTimeout(100)
  expect(await selected()).toBe(true)
})

test('the page has the keys again once the find bar, the address bar, a name or a link preview is done with', async () => {
  await open()
  const page = await visit('/alpha', 'Alpha')
  const toToolbar = async () => {
    await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.focus())
    await expect.poll(keys).toBe('toolbar')
  }
  await h.app.evaluate(() => (globalThis as any).scbActions.openFind())
  await h.chrome.getByRole('textbox', { name: 'Find in page' }).fill('words')
  await toToolbar()
  await button('Match case').focus()
  await h.chrome.keyboard.press('Escape')
  await expect(h.chrome.getByRole('textbox', { name: 'Find in page' })).toHaveCount(0)
  await expect.poll(keys).toBe(site.url('/alpha'))

  await toToolbar()
  await omnibox(h).focus()
  await h.chrome.keyboard.press('Escape')
  await expect.poll(keys).toBe(site.url('/alpha'))

  await invoke('tabs:set-group', ((await invoke('tabs:snapshot')) as { activeId: number }).activeId, 'Boats')
  await toToolbar()
  await h.chrome.getByRole('button', { name: /Boats group/ }).dblclick()
  await h.chrome.getByRole('textbox', { name: 'Group name' }).fill('Ships')
  await h.chrome.keyboard.press('Enter')
  await expect(h.chrome.getByRole('button', { name: /Ships group/ })).toBeVisible()
  await expect.poll(keys).toBe(site.url('/alpha'))

  await page.locator('#link').click({ modifiers: ['Shift'] })
  const overlay = await h.overlay()
  await expect(overlay.getByRole('button', { name: 'Open as tab' })).toBeVisible()
  const inPreview = (escape: boolean) =>
    h.app.evaluate(
      ({ webContents }, [url, press]) => {
        const contents = webContents.getAllWebContents().find((one) => one.getURL() === url)
        if (press) contents?.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
        else contents?.focus()
      },
      [site.url('/beta'), escape] as const
    )
  await expect
    .poll(async () => {
      await inPreview(false)
      return keys()
    })
    .toBe(site.url('/beta'))
  await inPreview(true)
  await expect(overlay.getByRole('button', { name: 'Open as tab' })).toHaveCount(0)
  await expect.poll(keys).toBe(site.url('/alpha'))
})

test('a folder keeps the keys once it’s named', async () => {
  await open([], { bookmarksBar: 'always' })
  for (const name of ['one', 'two']) await invoke('bookmarks:toggle', `https://${name}.example/`, name)
  const [one, two] = (await invoke('bookmarks:list')) as { id: number }[]
  await invoke('bookmarks:drop', { kind: 'bookmark', id: two!.id }, { at: 'on', bookmark: one!.id })
  await button('New folder').click()
  await (await h.overlay()).getByRole('menuitem', { name: 'Rename folder' }).click()
  await h.chrome.getByRole('textbox', { name: 'Folder name' }).fill('Numbers')
  await h.chrome.keyboard.press('Enter')
  await expect(button('Numbers')).toBeFocused()
})

test('a site’s question is reached with F6, and a button’s name never lands on it', async () => {
  await open()
  await go(h, site.url('/where'))
  const overlay = await h.overlay()
  const question = overlay.getByRole('alertdialog')
  await expect(question).toContainText('wants to know your location')
  const name = overlay.getByText('Menu', { exact: true })
  await expect(async () => {
    await omnibox(h).hover()
    await button('Menu').hover()
    await expect(name).toBeAttached({ timeout: 1500 })
  }).toPass()
  // This view covers only the question, so past its edge is out of sight.
  expect(await name.evaluate((element) => element.getBoundingClientRect().left - innerWidth)).toBeGreaterThanOrEqual(0)
  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F6' }))
  await expect.poll(keys).toBe('popup')
  await overlay.keyboard.press('Tab')
  await expect(question.getByRole('button', { name: 'Block' })).toBeFocused()
  await overlay.keyboard.press('Escape')
  await expect.poll(keys).toBe(site.url('/where'))
  await expect(question).toBeVisible()
  await question.getByRole('button', { name: 'Block' }).click()
  await expect(question).toHaveCount(0)
  await expect.poll(keys).toBe(site.url('/where'))
})

test('an app link’s question has room for the app’s whole name', async () => {
  await open()
  await h.app.evaluate(({ app }) => void (app.getApplicationNameForProtocol = () => 'The Longest Named Video Meeting Application'))
  await look('console')
  const page = await visit('/meeting', 'Meeting')
  await page.locator('#app').click()
  const words = (await h.overlay()).getByRole('alertdialog').getByText(/wants to open/)
  await expect(words).toBeVisible()
  expect(await words.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
  expect(await words.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
})

test('the downloads panel keeps its heading on one line with several going and one done', async () => {
  slow = createServer((request, response) => {
    if (request.url === '/') return void response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Files</title><a id="quick" href="/quick.bin">quick</a> <a id="slow" href="/slow.bin">slow</a>')
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', ...(request.url === '/slow.bin' ? { 'content-length': 1_000_000 } : {}) })
    if (request.url === '/slow.bin') response.write(Buffer.alloc(100_000))
    else response.end('done')
  })
  await new Promise<void>((ready) => slow!.listen(0, '127.0.0.1', ready))
  const address = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/`
  await open([], { downloadDir: newProfile() })
  await go(h, address)
  await expect(activeTab(h)).toContainText('Files')
  const page = await h.page(address)
  const panel = (await h.overlay()).getByRole('dialog', { name: 'Downloads' })
  const downloads = h.chrome.getByRole('button', { name: /^Downloads/ })
  await page.locator('#quick').click()
  await expect(downloads).toBeVisible()
  for (const going of [1, 2]) {
    await page.locator('#slow').click()
    await expect(downloads).toHaveAccessibleName(new RegExp(`${going} in progress`))
  }
  // It only opens by itself in the window in front, which another test's can be.
  if (!(await panel.isVisible())) await downloads.click()
  for (const name of ['Pause all', 'Clear finished']) {
    const words = panel.getByRole('button', { name })
    await expect(words).toBeVisible()
    expect(await words.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return range.getClientRects().length
    })).toBe(1)
  }
  await panel.getByRole('button', { name: /^Cancel/ }).first().click()
})
