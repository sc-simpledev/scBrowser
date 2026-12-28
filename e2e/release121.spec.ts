import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** 1.2.1: the hidden sidebar slides in and out, and can go over the page; shorter menus; two display fixes. */

let h: Harness
let site: Site | undefined
let mock: AiMock | undefined

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  site = undefined
  mock?.server.close()
  mock = undefined
})

const EDGE = 6
const page = async () => h.page(site!.url('/'))
/** The page's own view of its size, and how often it has been laid out at another one. */
const watchSize = (p: Page) =>
  p.evaluate(() => {
    const w = window as unknown as { widths: number[] }
    w.widths = []
    addEventListener('resize', () => w.widths.push(innerWidth))
  })
const widths = (p: Page) => p.evaluate(() => [...(window as unknown as { widths: number[] }).widths])
/** Where the page is in the window: its place, and what's cut off its left side. */
const placed = () =>
  h.app.evaluate(() => {
    const { scbTabs } = globalThis as any
    const view = scbTabs.tabs.get(scbTabs.activeId).view
    const holder = scbTabs.pages.getBounds()
    const { x, width } = view.getBounds()
    return { x: holder.x + x, width, from: Math.max(holder.x, holder.x + x), to: Math.min(holder.x + holder.width, holder.x + x + width) }
  })

async function open(settings: Record<string, unknown> = {}) {
  h = await launch()
  site = await serveSite({ '/': titled('Alpha', '<p>Some words on a page.</p>'.repeat(20)), '/b': titled('Beta') })
  await setSetting(h, { tabLayout: 'vertical' })
  await go(h, site.url('/'))
  await expect(activeTab(h)).toContainText('Alpha')
  // Hidden after that, as there are no tabs to look at once it is.
  await setSetting(h, settings)
  if (settings.sidebarAutoHide) await expect(h.chrome.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0)
  await expect.poll(async () => (await placed()).from).toBe(settings.sidebarAutoHide ? EDGE : (await placed()).x)
}
/** The pointer over the page, as the page's view hears of it. Events sent in have a button held, unlike a real pointer's. */
const point = (x: number, more: { type?: string; button?: string } = {}) =>
  h.app.evaluate((_, input) => {
    const { scbTabs } = globalThis as any
    scbTabs.contentsFor(scbTabs.activeId).emit('input-event', {}, input)
  }, { type: 'mouseMove', button: 'none', x, y: 200, ...more })
/** Where the system says the pointer is, in the window. */
const cursorAt = (x: number, y: number) =>
  h.app.evaluate(({ screen, BrowserWindow }, at) => {
    const bounds = BrowserWindow.getAllWindows()[0]!.getContentBounds()
    screen.getCursorScreenPoint = () => ({ x: bounds.x + at.x, y: bounds.y + at.y })
  }, { x, y })
const sidebar = () => h.chrome.getByRole('complementary', { name: 'Sidebar' })
const edge = () => h.chrome.getByTestId('sidebar-edge')

test('the hidden sidebar slides out beside the page, which is laid out once each way', async () => {
  await open({ sidebarAutoHide: true })
  await expect(sidebar()).toHaveCount(0)
  const whole = await placed()
  expect(whole.x).toBe(EDGE)
  const p = await page()
  await watchSize(p)
  // Every place it's drawn at on the way.
  await h.chrome.evaluate(() => {
    const seen: number[] = ((window as any).seen = [])
    const look = () => {
      const aside = document.querySelector('aside[aria-label="Sidebar"]')
      if (aside) seen.push(Math.round(aside.getBoundingClientRect().right))
      requestAnimationFrame(look)
    }
    look()
  })
  await edge().dispatchEvent('mouseover')
  await expect(sidebar()).toBeVisible()
  const width = await sidebar().evaluate((element) => (element as HTMLElement).offsetWidth)
  await expect.poll(placed).toEqual({ x: width, width: whole.width + EDGE - width, from: width, to: whole.to })
  const seen = (await h.chrome.evaluate(() => (window as any).seen)) as number[]
  const between = seen.filter((right) => right > 0 && right < width)
  expect(between.length).toBeGreaterThan(1)
  expect([...between]).toEqual([...between].sort((a, b) => a - b))
  await expect.poll(() => widths(p)).toHaveLength(1)

  await h.chrome.evaluate(() => void ((window as any).seen.length = 0))
  await sidebar().dispatchEvent('mouseout')
  await expect(sidebar()).toHaveCount(0)
  await expect.poll(placed).toEqual(whole)
  const back = ((await h.chrome.evaluate(() => (window as any).seen)) as number[]).filter((right) => right > 0 && right < width)
  expect(back.length).toBeGreaterThan(1)
  expect([...back]).toEqual([...back].sort((a, b) => b - a))
  await expect.poll(() => widths(p)).toHaveLength(2)
})

test('it can go over the page, which keeps its place, its size and its other half in use', async () => {
  await open({ sidebarAutoHide: true, sidebarOverPage: true })
  await expect(sidebar()).toHaveCount(0)
  const whole = await placed()
  const p = await page()
  await watchSize(p)
  await edge().dispatchEvent('mouseover')
  await expect(sidebar()).toBeVisible()
  const width = await sidebar().evaluate((element) => (element as HTMLElement).offsetWidth)
  await expect.poll(placed).toEqual({ ...whole, from: width })
  // A tab picked from it takes the same place, cut off at the same line.
  await h.app.evaluate((_, url) => (globalThis as any).scbTabs.create(url), site!.url('/b'))
  await expect(activeTab(h)).toContainText('Beta')
  await expect.poll(placed).toEqual({ ...whole, from: width })
  await h.chrome.getByRole('tab', { name: /Alpha/ }).click()
  await expect.poll(placed).toEqual({ ...whole, from: width })
  // Folded to a rail, less of the page is covered.
  await h.chrome.getByRole('button', { name: 'Collapse tabs' }).click()
  await expect.poll(async () => (await placed()).from).toBeLessThan(60)
  await sidebar().dispatchEvent('mouseout')
  await expect(sidebar()).toHaveCount(0)
  await expect.poll(placed).toEqual(whole)
  expect(await widths(p)).toEqual([])
})

test('turning round half way, and motion turned off', async () => {
  await open({ sidebarAutoHide: true, sidebarOverPage: true })
  const whole = await placed()
  for (let i = 0; i < 4; i++) {
    await edge().dispatchEvent('mouseover')
    await h.chrome.waitForTimeout(40)
    await h.chrome.evaluate(() => window.dispatchEvent(new Event('blur')))
    await h.chrome.waitForTimeout(40)
  }
  await expect(sidebar()).toHaveCount(0)
  await expect.poll(placed).toEqual(whole)
  // Sent back before it has moved at all, in the same frame.
  for (let i = 0; i < 3; i++) {
    await h.chrome.evaluate(async () => {
      document.querySelector('[data-testid="sidebar-edge"]')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      await Promise.resolve()
      window.dispatchEvent(new Event('blur'))
    })
    await expect(sidebar()).toHaveCount(0)
  }
  await expect.poll(placed).toEqual(whole)
  await setSetting(h, { performanceMode: true })
  await edge().dispatchEvent('mouseover')
  await expect(sidebar()).toBeVisible()
  await expect.poll(async () => (await placed()).from).toBeGreaterThan(100)
  await h.chrome.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(sidebar()).toHaveCount(0)
  await expect.poll(placed).toEqual(whole)
  // Turned off while it's out, the sidebar has its own place again and the page is whole.
  await setSetting(h, { performanceMode: false })
  await edge().dispatchEvent('mouseover')
  await expect(sidebar()).toBeVisible()
  await setSetting(h, { sidebarAutoHide: false })
  const width = await sidebar().evaluate((element) => (element as HTMLElement).offsetWidth)
  await expect.poll(placed).toEqual({ x: width, width: whole.width + EDGE - width, from: width, to: whole.to })
})

test('Design offers it once the sidebar hides', async () => {
  await open()
  await go(h, 'sc://design/#layout')
  const settings = await h.page('sc://design')
  const over = settings.getByRole('switch', { name: 'Show it over the page' })
  await expect(settings.getByRole('switch', { name: 'Hide the sidebar until the pointer reaches it' })).toBeVisible()
  await expect(over).toHaveCount(0)
  await settings.getByRole('switch', { name: 'Hide the sidebar until the pointer reaches it' }).click()
  if (process.platform === 'darwin') return void (await expect(over).toHaveCount(0))
  await over.click()
  await expect(over).toBeChecked()
})

test('the page’s first pixels bring the sidebar out in a window, whose own edge is taken by resizing it', async () => {
  await open({ sidebarAutoHide: true, sidebarOverPage: true })
  await cursorAt(700, 400)
  await point(300)
  await expect(sidebar()).toHaveCount(0)
  await point(3)
  await expect(sidebar()).toBeVisible()
  // It waits for as long as the pointer stays there, and goes once it moves on over the page.
  await h.chrome.waitForTimeout(600)
  await expect(sidebar()).toBeVisible()
  await point(400)
  await expect(sidebar()).toHaveCount(0)
  // Out of the window past that edge, or up to the toolbar, the page only hears that the pointer left.
  await point(3)
  await expect(sidebar()).toBeVisible()
  await point(-20, { type: 'mouseLeave' })
  await expect(sidebar()).toHaveCount(0)
  // Words selected right up to the edge of the page, which the sidebar would move under the pointer.
  await point(3, { button: 'left' })
  await point(-8, { button: 'left' })
  await h.chrome.waitForTimeout(500)
  await expect(sidebar()).toHaveCount(0)
})

test('it stays while it’s in use: under a still pointer, being renamed in, or dragged by its edge', async () => {
  await open({ sidebarAutoHide: true, sidebarOverPage: true })
  // Slid out under a pointer that had already stopped, which nothing here hears of.
  await cursorAt(100, 400)
  await edge().dispatchEvent('mouseover')
  await expect(sidebar()).toBeVisible()
  await edge().dispatchEvent('mouseout')
  await h.chrome.waitForTimeout(1000)
  await expect(sidebar()).toBeVisible()
  await cursorAt(700, 400)
  await expect(sidebar()).toHaveCount(0)

  // A group's name, with the pointer moved out of the way.
  await h.app.evaluate(() => {
    const { scbTabs } = globalThis as any
    scbTabs.setGroup([scbTabs.activeId], 'Trip')
  })
  await edge().dispatchEvent('mouseover')
  await sidebar().getByRole('button', { name: /^Trip group/ }).dblclick()
  const name = h.chrome.getByRole('textbox', { name: 'Group name' })
  await expect(name).toBeFocused()
  await sidebar().dispatchEvent('mouseout')
  await h.chrome.waitForTimeout(1000)
  await name.fill('Holiday')
  await name.press('Enter')
  await expect.poll(() => h.app.evaluate(() => (globalThis as any).scbTabs.groupNames())).toEqual(['Holiday'])
  await expect(sidebar()).toHaveCount(0)

  // Wider than it goes, with the pointer resting out over the page.
  await edge().dispatchEvent('mouseover')
  await expect.poll(async () => (await placed()).from).toBe(240)
  const handle = (await sidebar().getByRole('separator', { name: 'Sidebar width' }).boundingBox())!
  await h.chrome.mouse.move(handle.x + 2, handle.y + 300)
  await h.chrome.mouse.down()
  await h.chrome.mouse.move(700, handle.y + 300, { steps: 5 })
  await h.chrome.waitForTimeout(1000)
  expect(await sidebar().evaluate((element) => (element as HTMLElement).offsetWidth)).toBe(480)
  await h.chrome.mouse.up()
  await expect(sidebar()).toHaveCount(0)
})

test('a tab pressed and dragged from it onto the page goes beside the one that was open', async () => {
  await open({ sidebarAutoHide: true, sidebarOverPage: true })
  const state = () => h.app.evaluate(() => (globalThis as any).scbTabs.snapshot() as { activeId: number; splitIds: number[] })
  const alpha = (await state()).activeId
  const beta = await h.app.evaluate((_, url) => (globalThis as any).scbTabs.create(url, { activate: false }) as number, site!.url('/b'))
  await cursorAt(700, 400)
  await edge().dispatchEvent('mouseover')
  const tab = sidebar().getByRole('tab', { name: /Beta/ })
  const data = await h.chrome.evaluateHandle(() => new DataTransfer())
  const drop = h.chrome.getByTestId('split-drop')
  /** A real press opens the tab, whose page then takes the keyboard, before the drag starts. */
  const drag = async () => {
    await tab.dispatchEvent('mousedown', { button: 0 })
    await expect.poll(async () => (await state()).activeId).toBe(beta)
    await h.chrome.evaluate(() => window.dispatchEvent(new Event('blur')))
    // Held for a while first: longer than the sidebar takes to go.
    await h.chrome.waitForTimeout(700)
    await tab.dispatchEvent('dragstart', { dataTransfer: data })
    await expect(drop).toBeVisible()
    await h.chrome.waitForTimeout(800)
    // Its tab has to still be there, or the drag's end would never come and the page would stay away.
    await expect(tab).toBeVisible()
  }
  await drag()
  await tab.dispatchEvent('dragend', { dataTransfer: data })
  await expect(drop).toHaveCount(0)
  await expect(sidebar()).toHaveCount(0)
  await expect.poll(() => h.app.evaluate(() => (globalThis as any).scbTabs.resizing)).toBe(false)
  expect((await state()).splitIds).toEqual([])

  await h.app.evaluate((_, id) => (globalThis as any).scbTabs.activate(id), alpha)
  await edge().dispatchEvent('mouseover')
  await expect(sidebar().getByRole('tab', { name: /Alpha/, selected: true })).toBeVisible()
  await drag()
  const box = (await drop.boundingBox())!
  const at = { clientX: box.x + box.width * 0.75, clientY: box.y + box.height / 2 }
  await drop.dispatchEvent('dragover', { dataTransfer: data, ...at })
  await drop.dispatchEvent('drop', { dataTransfer: data, ...at })
  await tab.dispatchEvent('dragend', { dataTransfer: data })
  await expect.poll(async () => (await state()).splitIds).toEqual([alpha, beta])

  // Only pressed and let go, the tab opens and the sidebar goes, as the page has the keyboard.
  await h.app.evaluate(() => (globalThis as any).scbTabs.endSplit())
  await expect(sidebar()).toHaveCount(0)
  await edge().dispatchEvent('mouseover')
  await tab.dispatchEvent('mousedown', { button: 0 })
  await h.chrome.evaluate(() => window.dispatchEvent(new Event('blur')))
  await h.chrome.waitForTimeout(500)
  await expect(tab).toBeVisible()
  await tab.dispatchEvent('mouseup', { button: 0 })
  await expect(sidebar()).toHaveCount(0)
})

test('tabs moved to the top while it’s half way leave split view’s bars over their pages', async () => {
  await open({ sidebarAutoHide: true })
  await h.app.evaluate((_, url) => {
    const { scbTabs } = globalThis as any
    scbTabs.startSplit(scbTabs.create(url, { activate: false }))
  }, site!.url('/b'))
  // Gone in the middle of the slide, at whatever step that is.
  await h.chrome.evaluate(async () => {
    document.querySelector('[data-testid="sidebar-edge"]')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    while (!document.documentElement.style.getPropertyValue('--sc-page-shift')) await new Promise(requestAnimationFrame)
    await window.scb.invoke('settings:set', { tabLayout: 'horizontal' })
  })
  await expect(sidebar()).toHaveCount(0)
  await expect.poll(() => h.chrome.evaluate(() => document.documentElement.style.getPropertyValue('--sc-page-shift'))).toBe('')
})

test('the intro seen again covers a site open in the side panel, which comes back after it', async () => {
  await open()
  await setSetting(h, { sidebarSites: [{ url: site!.url('/b'), title: 'Beta' }] })
  await h.chrome.getByRole('button', { name: 'Beta' }).click()
  const panelShows = () =>
    h.app.evaluate(({ BrowserWindow }, url) => {
      const view = BrowserWindow.getAllWindows()[0]!.contentView.children.find((child) => (child as Electron.WebContentsView).webContents?.getURL() === url)
      return !!view?.getVisible()
    }, site!.url('/b'))
  await expect.poll(panelShows).toBe(true)
  await go(h, 'sc://settings/#about')
  const settings = await h.page('sc://settings')
  await settings.getByRole('heading', { level: 1 }).first().waitFor()
  // The page goes as it asks, so there's no answer to wait for.
  await settings.evaluate(() => void (window as any).scbInternal.invoke('welcome:replay'))
  await expect.poll(panelShows).toBe(false)
  // Closed part way, rather than finished.
  await h.app.evaluate((_, url) => {
    const { scbTabs } = globalThis as any
    const intro = scbTabs.activeId
    scbTabs.create(url)
    scbTabs.close(intro)
  }, site!.url('/'))
  await expect.poll(panelShows).toBe(true)
})

test('a site in the side panel can ask for a permission', async () => {
  await open()
  await setSetting(h, { sidebarSites: [{ url: site!.url('/b'), title: 'Beta' }] })
  await h.chrome.getByRole('button', { name: 'Beta' }).click()
  const panel = await h.page(site!.url('/b'))
  await expect(panel).toHaveTitle('Beta')
  const answer = panel.evaluate(() => new Promise((done) => navigator.geolocation.getCurrentPosition(() => done('told'), (error) => done(error.code === error.PERMISSION_DENIED ? 'refused' : 'allowed'))))
  const overlay = await h.overlay()
  await overlay.getByRole('button', { name: /^(Block|Don.t allow|Deny)/ }).click()
  expect(await answer).toBe('refused')
})

type Row = { label?: string; type?: string; submenu?: Row[] }
/** Every row of a menu, with the ones inside others after their own name. */
const all = (rows: Row[], under = ''): string[] => rows.flatMap((row) => (row.label ? [`${under}${row.label}`, ...(row.submenu ? all(row.submenu, `${under}${row.label} › `) : [])] : []))

test('the More, tab and page menus are short, and everything they had is still in them', async () => {
  await open()
  await h.app.evaluate((_, url) => (globalThis as any).scbTabs.create(url, { activate: false }), site!.url('/b'))
  await h.app.evaluate(({ Menu }) => {
    Menu.buildFromTemplate = ((template: unknown) => {
      ;(globalThis as any).lastMenu = template
      return { popup: () => undefined, append: () => undefined }
    }) as never
  })
  const menu = async (open: () => Promise<unknown>) => {
    await h.app.evaluate(() => void ((globalThis as any).lastMenu = null))
    await open()
    await expect.poll(() => h.app.evaluate(() => Array.isArray((globalThis as any).lastMenu))).toBe(true)
    return (await h.app.evaluate(() => JSON.parse(JSON.stringify((globalThis as any).lastMenu)))) as Row[]
  }
  const shown = (rows: Row[]) => rows.filter((row) => row.label).length

  const more = await menu(() => h.chrome.getByRole('button', { name: 'Menu' }).click())
  expect(shown(more)).toBeLessThanOrEqual(18)
  expect(all(more)).toEqual(
    expect.arrayContaining([
      ...['New tab', 'New window', 'New private window', 'History', 'Downloads', 'Find in page…', 'VPN', 'Settings', 'Quit'],
      ...['Tabs › Search tabs', 'Tabs › Split view', 'Bookmarks › Bookmark all tabs…', 'Library › Reading list', 'AI › Assistant', 'Focus › Site blocker'],
      ...['This page › Print…', 'This page › Screenshot', 'This page › Screenshot and mark up…', 'This page › Reader view', 'This page › Translate page', 'This page › Install this site as an app…', 'This page › View page source'],
      ...['More tools › Command palette', 'More tools › Open file…', 'More tools › Notifications', 'More tools › Performance Mode', 'More tools › scTerminal', 'More tools › Task Manager', 'More tools › Developer tools'],
      expect.stringMatching(/^Zoom \(\d+%\) › Full screen$/)
    ])
  )

  const ids = (await h.app.evaluate(() => (globalThis as any).scbTabs.snapshot().tabs.map((tab: { id: number }) => tab.id))) as number[]
  const tab = await menu(() => h.chrome.evaluate((id) => window.scb.invoke('tabs:context-menu', id), ids[1]!))
  expect(shown(tab)).toBeLessThanOrEqual(15)
  expect(all(tab)).toEqual(
    expect.arrayContaining([
      ...['Reload', 'Duplicate', 'Pin tab', 'Mute tab', 'Open in split view', 'Close', 'Close other tabs'],
      ...['Group › New group', 'Group › Group all tabs by site', 'Move or send › New window', 'Move or send › Open in container › No container'],
      ...['Put away › Sleep tab', 'Put away › Archive tab', 'Put away › Snooze tab', 'This page and site › Restart page', 'This page and site › Reload every › Off', 'This page and site › Mute site', 'This page and site › Keep this site awake'],
      ...['With AI › Organise tabs into groups', 'All tabs › New tab', 'All tabs › Search tabs', 'All tabs › Copy links of all tabs', 'All tabs › Bookmark all tabs…', 'All tabs › Close duplicate tabs']
    ])
  )

  const p = await page()
  const onPage = await menu(() => p.locator('p').nth(3).click({ button: 'right' }))
  expect(shown(onPage)).toBeLessThanOrEqual(17)
  expect(all(onPage)).toEqual(
    expect.arrayContaining([
      ...['Back', 'Reload', 'Save page as…', 'Print…', 'Screenshot', 'Reader view', 'Read aloud', 'Translate page', 'View page source', 'Inspect'],
      ...['Save for later › Bookmark this page', 'Save for later › Add to reading list', 'Save for later › Add page to the sidebar', 'Save for later › Watch for changes', 'Save for later › Watched pages…'],
      ...['Copy or share › Copy page address', 'Copy or share › Copy as Markdown link', 'Copy or share › QR code for this page', 'Ask AI › Summarise page', 'Ask AI › Ask about part of the page…', 'This site › Hide part of this page…', 'This site › Forget this site…']
    ])
  )
})

test('a long chat’s name is cut with dots beside an open report, with its menu still there', async () => {
  mock = await startAiMock()
  h = await launch(undefined, [], { SCTERRA_AI_URL: `${mock.url}/v1` })
  await h.chrome.evaluate(() => void window.scb.invoke('ai:enable-hosted'))
  await setSetting(h, { saveChats: true })
  await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1320, 860))
  await go(h, 'sc://assistant')
  const chat = await h.page('sc://assistant')
  mock.queue.push('Here.\n\n```scterra-report\n' + JSON.stringify({ title: 'Stations', summary: 'Still reporting.', theme: 'clean', blocks: [{ type: 'paragraph', text: 'Heat the sensors.' }] }) + '\n```')
  const box = chat.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Which of the coastal weather stations are still reporting every single hour this winter')
  await box.press('Enter')
  await chat.getByText('Heat the sensors.').waitFor()
  const title = chat.getByRole('button', { name: /^Which of the coastal/ }).and(chat.locator('[aria-haspopup="menu"]'))
  await expect(title).toBeVisible()
  const seen = await title.evaluate((button) => {
    const words = button.querySelector('span')!
    const bar = button.closest('.h-14')!.getBoundingClientRect()
    return { cut: words.scrollWidth > words.clientWidth, dots: getComputedStyle(words).textOverflow, inside: button.getBoundingClientRect().right <= bar.right, arrow: button.querySelector('svg:last-child')!.getBoundingClientRect().right <= bar.right }
  })
  expect(seen).toEqual({ cut: true, dots: 'ellipsis', inside: true, arrow: true })
})
