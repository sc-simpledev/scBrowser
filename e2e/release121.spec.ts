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

test('Settings offers it once the sidebar hides', async () => {
  await open()
  await go(h, 'sc://settings/#tabs')
  const settings = await h.page('sc://settings')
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
  const point = (x: number) =>
    h.app.evaluate((_, at) => {
      const { scbTabs } = globalThis as any
      scbTabs.contentsFor(scbTabs.activeId).sendInputEvent({ type: 'mouseMove', x: at, y: 200 })
    }, x)
  await point(300)
  await expect(sidebar()).toHaveCount(0)
  await point(3)
  await expect(sidebar()).toBeVisible()
  // It waits for as long as the pointer stays there, and goes once it moves on over the page.
  await h.chrome.waitForTimeout(600)
  await expect(sidebar()).toBeVisible()
  await point(400)
  await expect(sidebar()).toHaveCount(0)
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
      ...['More tools › Command palette', 'More tools › Open file…', 'More tools › Notifications', 'More tools › Performance Mode', 'More tools › Task Manager', 'More tools › Developer tools'],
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
