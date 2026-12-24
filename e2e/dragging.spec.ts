import { execFileSync } from 'node:child_process'
import { expect, test, type Locator } from '@playwright/test'
import { activeTab, go, launch, newProfile, serveSite, setSetting, titled, type Harness, type Site } from './app'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * Dropping links, tabs and bookmarks on the bookmarks, and tabs on one another (1.2.2). A page and the
 * browser's interface are views of their own, and only a real pointer drags between them: those tests
 * need xdotool, an X display and one worker, and skip themselves without. The rest are made up, so CI runs them.
 */

let h: Harness
let site: Site

const LINKS = `<!doctype html><title>Links page</title><body style="margin:0;font:20px sans-serif">
<a id=js style="display:block;width:300px;height:60px;background:#cfc" href="javascript:document.title='It ran'">Rename <b>page</b></a>
<a id=ln style="display:block;width:300px;height:60px;background:#ccf" href="/gammapage?x=1">Gamma, by its link</a>`

test.beforeEach(async () => {
  site = await serveSite({ '/alphapage': titled('Alpha page'), '/betapage': titled('Beta page'), '/gammapage': titled('Gamma page'), '/gammapage?x=1': titled('Gamma page'), '/linkspage': LINKS })
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.close()
})

type Listed = { id: number; url: string; title: string; groupId: number | null }
const bookmarks = () => h.chrome.evaluate(() => window.scb.invoke('bookmarks:list')) as Promise<Listed[]>
const folders = () => h.chrome.evaluate(() => window.scb.invoke('bookmarks:groups')) as Promise<{ id: number; name: string }[]>
const tabsNow = () => h.app.evaluate(() => (globalThis as unknown as { scbTabs: { snapshot(): { tabs: { id: number; title: string; group: string | null }[] } } }).scbTabs.snapshot().tabs)
const grouped = async () => (await tabsNow()).map((tab) => `${tab.title.split(' ')[0]}${tab.group ? `:${tab.group}` : ''}`)
const bar = () => h.chrome.getByRole('toolbar', { name: 'Bookmarks' })
const keep = (path: string, title: string) => h.chrome.evaluate(([url, name]) => window.scb.invoke('bookmarks:toggle', url, name), [site.url(path), title] as const)

/** The tab in view. In the rail it's only an icon, with its title for a name. */
const inView = (name: string) => expect(h.chrome.getByRole('tab', { name, selected: true })).toBeVisible()

async function threeTabs() {
  await go(h, site.url('/alphapage'))
  await inView('Alpha page')
  for (const [path, title] of [['/betapage', 'Beta page'], ['/gammapage', 'Gamma page']] as const) {
    await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url(path))
    await inView(title)
  }
}

/** Drags inside the interface, holding at `along` of the way across (or down) the target before letting go. */
async function dragOnto(from: Locator, to: Locator, along: number, axis: 'x' | 'y' = 'y') {
  const a = (await from.boundingBox())!
  await h.chrome.mouse.move(a.x + a.width / 3, a.y + a.height / 2)
  await h.chrome.mouse.down()
  await h.chrome.mouse.move(a.x + a.width / 3 + 6, a.y + a.height / 2 + 6, { steps: 3 })
  const b = (await to.boundingBox())!
  const [x, y] = axis === 'y' ? [b.x + b.width / 3, b.y + b.height * along] : [b.x + b.width * along, b.y + b.height / 2]
  await h.chrome.mouse.move(x, y, { steps: 4 })
  await h.chrome.waitForTimeout(260)
  return () => h.chrome.mouse.up()
}

/** What a page's link looks like to the interface as it's dragged over and let go. */
const dropLink = (target: Locator, data: Record<string, string>, along = 0.5) =>
  target.evaluate(
    (element, [data, along]) => {
      const box = element.getBoundingClientRect()
      const transfer = new DataTransfer()
      for (const [type, value] of Object.entries(data)) transfer.setData(type, value)
      const at = { bubbles: true, cancelable: true, clientX: box.left + box.width * along, clientY: box.top + box.height / 2, dataTransfer: transfer }
      element.dispatchEvent(new DragEvent('dragenter', at))
      const taken = !element.dispatchEvent(new DragEvent('dragover', at))
      return new Promise<boolean>((done) => setTimeout(() => (element.dispatchEvent(new DragEvent('drop', at)), done(taken)), 80))
    },
    [data, along] as const
  )

const anchor = (url: string, words: string) => ({ 'text/uri-list': url, 'text/plain': url, 'text/html': `<a href="${url}">${words}</a>` })

for (const layout of ['side', 'top', 'new sidebar', 'rail'] as const) {
  test(`a tab held on another goes in a group with it (${layout})`, async () => {
    const profile = newProfile()
    if (layout === 'new sidebar') writeFileSync(join(profile, 'flags.json'), JSON.stringify(['new-sidebar']))
    h = await launch(profile)
    await setSetting(h, { tabLayout: layout === 'top' ? 'horizontal' : 'vertical', verticalTabsCollapsed: layout === 'rail' })
    await threeTabs()
    const tab = (name: string) => h.chrome.getByRole('tab', { name })
    const axis = layout === 'top' ? 'x' : 'y'
    let drop = await dragOnto(tab('Gamma page'), tab('Beta page'), 0.5, axis)
    await expect(h.chrome.locator('[data-joining]')).toHaveCount(1)
    await expect(tab('Beta page')).toHaveAttribute('data-joining', 'true')
    await drop()
    await expect.poll(grouped).toEqual(['Alpha', 'Beta:Group 1', 'Gamma:Group 1'])
    await expect(h.chrome.locator('[data-joining]')).toHaveCount(0)
    // The third joins the group they're in, wherever in it it's dropped.
    drop = await dragOnto(tab('Alpha page'), tab('Beta page'), 0.5, axis)
    await drop()
    await expect.poll(grouped).toEqual(['Beta:Group 1', 'Gamma:Group 1', 'Alpha:Group 1'])
    // The page comes back once the drag is over.
    await expect.poll(() => h.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.contentView.children.some((child) => child.getVisible()))).toBe(true)
  })
}

test('a tab passing over others is moved, not grouped, and a group’s name takes one', async () => {
  h = await launch()
  await setSetting(h, { tabLayout: 'vertical', verticalTabsCollapsed: false })
  await threeTabs()
  const tab = (name: string) => h.chrome.getByRole('tab', { name })
  let drop = await dragOnto(tab('Alpha page'), tab('Gamma page'), 0.9)
  await drop()
  await expect.poll(grouped).toEqual(['Beta', 'Gamma', 'Alpha'])
  // Its place barely entered: nothing happens.
  drop = await dragOnto(tab('Beta page'), tab('Gamma page'), 0.1)
  await expect(h.chrome.locator('[data-joining]')).toHaveCount(0)
  await drop()
  await expect.poll(grouped).toEqual(['Beta', 'Gamma', 'Alpha'])
  await h.chrome.evaluate((id) => window.scb.invoke('tabs:set-group', id, 'Trip'), (await tabsNow())[0]!.id)
  await expect.poll(grouped).toEqual(['Beta:Trip', 'Gamma', 'Alpha'])
  drop = await dragOnto(tab('Alpha page'), h.chrome.getByRole('button', { name: /^Trip group/ }), 0.5)
  await drop()
  await expect.poll(grouped).toEqual(['Beta:Trip', 'Alpha:Trip', 'Gamma'])
})

test('one bookmark dropped on another makes a folder of the two, named there and then', async () => {
  h = await launch()
  await keep('/alphapage', 'Alpha')
  await keep('/betapage', 'Beta')
  await keep('/gammapage', 'Gamma')
  const button = (name: string) => bar().getByRole('button', { name, exact: true })
  await expect(button('Gamma')).toBeVisible()
  let drop = await dragOnto(button('Gamma'), button('Alpha'), 0.5, 'x')
  await drop()
  const name = bar().getByRole('textbox', { name: 'Folder name' })
  await expect(name).toHaveValue('New folder')
  await name.fill('Work')
  await name.press('Enter')
  await expect(button('Work')).toBeVisible()
  const [work] = await folders()
  expect(work!.name).toBe('Work')
  expect((await bookmarks()).map((one) => [one.title, one.groupId === work!.id])).toEqual(expect.arrayContaining([['Alpha', true], ['Gamma', true], ['Beta', false]]))
  // On a folder goes into it; at the end of one goes beside it.
  drop = await dragOnto(button('Beta'), button('Work'), 0.05, 'x')
  await drop()
  await expect.poll(() => bar().getByRole('button').allTextContents()).toEqual(['Beta', 'Work'])
  drop = await dragOnto(button('Beta'), button('Work'), 0.5, 'x')
  await drop()
  await expect.poll(async () => (await bookmarks()).every((one) => one.groupId === work!.id)).toBe(true)
})

test('links and script buttons dropped on the bar are bookmarked where they land', async () => {
  h = await launch()
  await keep('/alphapage', 'Alpha')
  await keep('/betapage', 'Beta')
  const beta = bar().getByRole('button', { name: 'Beta', exact: true })
  expect(await dropLink(beta, anchor(site.url('/gammapage'), 'Gamma &amp; <i>co</i>'), 0.1)).toBe(true)
  await expect.poll(() => bar().getByRole('button').allTextContents()).toEqual(['Alpha', 'Gamma & co', 'Beta'])
  // A script comes with its address blanked out.
  const code = "javascript:document.title='It ran'"
  await dropLink(bar(), { 'text/uri-list': 'about:blank#blocked', 'text/plain': code, 'text/html': `<a href="${code}">Rename page</a>` }, 0.9)
  await expect.poll(() => bar().getByRole('button').allTextContents()).toEqual(['Alpha', 'Gamma & co', 'Beta', 'Rename page'])
  // And runs on the page in view.
  await go(h, site.url('/alphapage'))
  await expect(activeTab(h)).toContainText('Alpha page')
  await bar().getByRole('button', { name: 'Rename page' }).click()
  await expect(activeTab(h)).toContainText('It ran')
  // One that's there already is moved, never doubled or taken away.
  await dropLink(bar().getByRole('button', { name: 'Alpha', exact: true }), anchor(site.url('/betapage'), 'Beta again'), 0.1)
  await expect.poll(() => bar().getByRole('button').allTextContents()).toEqual(['Beta', 'Alpha', 'Gamma & co', 'Rename page'])
  // Words that aren't an address are turned away.
  expect(await dropLink(bar(), { 'text/plain': 'just words' })).toBe(false)
  expect((await bookmarks()).length).toBe(4)
})

test('with no bookmarks showing, the bar comes out for a link and stays long enough to see it land', async () => {
  h = await launch()
  await setSetting(h, { bookmarksBar: 'bookmarks-page' })
  await go(h, site.url('/alphapage'))
  await expect(activeTab(h)).toContainText('Alpha page')
  await expect(bar()).toHaveCount(0)
  const link = anchor(site.url('/betapage'), 'Beta')
  await h.chrome.evaluate((data) => {
    const transfer = new DataTransfer()
    for (const [type, value] of Object.entries(data)) transfer.setData(type, value)
    document.body.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, link)
  await expect(bar()).toContainText('Drop the link here to bookmark it')
  await dropLink(bar(), link)
  await expect(bar().getByRole('button', { name: 'Beta' })).toBeVisible()
  await expect(bar()).toHaveCount(0)
  expect((await bookmarks()).map((one) => one.title)).toEqual(['Beta'])
})

test('a tab dropped on the bookmarks is bookmarked, on the bar and down the side', async () => {
  h = await launch()
  await setSetting(h, { tabLayout: 'vertical', verticalTabsCollapsed: false })
  await keep('/alphapage', 'Alpha')
  await threeTabs()
  let drop = await dragOnto(h.chrome.getByRole('tab', { name: 'Beta page' }), bar().getByRole('button', { name: 'Alpha' }), 0.9, 'x')
  await drop()
  await expect.poll(() => bar().getByRole('button').allTextContents()).toEqual(['Alpha', 'Beta page'])
  await setSetting(h, { bookmarksLayout: 'vertical' })
  const side = h.chrome.getByRole('navigation', { name: 'Bookmarks' })
  drop = await dragOnto(h.chrome.getByRole('tab', { name: 'Gamma page' }), side.getByRole('button', { name: 'Beta page' }), 0.9, 'x')
  await drop()
  await expect.poll(async () => (await bookmarks()).map((one) => one.title)).toEqual(['Alpha', 'Beta page', 'Gamma page'])
  // Tiles make a folder too.
  drop = await dragOnto(side.getByRole('button', { name: 'Alpha' }), side.getByRole('button', { name: 'Gamma page' }), 0.5, 'x')
  await drop()
  await side.getByRole('textbox', { name: 'Folder name' }).press('Escape')
  await expect(side.getByRole('button', { name: 'New folder' })).toBeVisible()
  // The tabs themselves stay as they were.
  await expect.poll(grouped).toEqual(['Alpha', 'Beta', 'Gamma'])
})

test('the Bookmarks page takes dropped links, and its rows go into folders and make them', async () => {
  h = await launch()
  await keep('/alphapage', 'Alpha')
  await keep('/betapage', 'Beta')
  await go(h, 'sc://bookmarks')
  const page = await h.page('sc://bookmarks')
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name })
  await expect(row('Beta')).toBeVisible()
  // A link from a page beside it, let go on the empty part.
  expect(await dropLink(page.locator('main'), anchor(site.url('/gammapage'), 'Gamma'))).toBe(true)
  await expect(row('Gamma')).toBeVisible()
  // One row on another's middle.
  await row('Gamma').getByRole('link').dragTo(row('Alpha'), { targetPosition: { x: 80, y: 28 } })
  const name = page.getByRole('textbox', { name: 'Name of folder New folder' })
  await expect(name).toBeFocused()
  await name.fill('Work')
  await name.press('Enter')
  await expect(page.getByRole('region', { name: 'Work' }).getByRole('listitem')).toHaveCount(2)
  await row('Beta').getByRole('link').dragTo(page.getByRole('button', { name: /^Work/ }), { targetPosition: { x: 80, y: 20 } })
  await expect(page.getByRole('region', { name: 'Work' }).getByRole('listitem')).toHaveCount(3)
  // Let go over nothing, a row stays put.
  await row('Beta').getByRole('link').dragTo(page.getByRole('heading', { name: 'Bookmarks' }))
  await page.waitForTimeout(200)
  await expect(page.getByRole('region', { name: 'Work' }).getByRole('listitem')).toHaveCount(3)
})

test('the new sidebar has New tab straight under the last tab, and in sight however many there are', async () => {
  const profile = newProfile()
  writeFileSync(join(profile, 'flags.json'), JSON.stringify(['new-sidebar']))
  h = await launch(profile)
  await setSetting(h, { tabLayout: 'vertical', verticalTabsCollapsed: false })
  await threeTabs()
  const button = h.chrome.getByTestId('new-sidebar').getByRole('button', { name: 'New tab', exact: true })
  const last = h.chrome.getByRole('tab', { name: 'Gamma page' })
  const gap = async () => (await button.boundingBox())!.y - ((await last.boundingBox())!.y + (await last.boundingBox())!.height)
  expect(await gap()).toBeGreaterThanOrEqual(0)
  expect(await gap()).toBeLessThan(12)
  await h.chrome.getByTestId('empty-space').dblclick()
  await expect.poll(async () => (await tabsNow()).length).toBe(4)
  await h.app.evaluate(() => {
    const { scbTabs } = globalThis as unknown as { scbTabs: { create(url?: string): number } }
    for (let i = 0; i < 40; i++) scbTabs.create()
  })
  await expect.poll(async () => (await tabsNow()).length).toBe(44)
  await expect(button).toBeInViewport({ ratio: 1 })
  await button.click()
  await expect.poll(async () => (await tabsNow()).length).toBe(45)
})

test('with a real pointer, a page’s script button and link go to the bar', async () => {
  // Other tests' windows open over this one on the same display, and take the pointer.
  test.skip(test.info().config.workers !== 1, 'Needs the display to itself: run with --workers 1')
  const x = (...args: (string | number)[]) => execFileSync('xdotool', args.map(String))
  try {
    x('getmouselocation')
  } catch {
    test.skip(true, 'Needs xdotool and an X display')
  }
  h = await launch()
  await go(h, site.url('/linkspage'))
  const page = await h.page('/linkspage')
  await h.chrome.waitForTimeout(700)
  const bounds = await h.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.getContentBounds())
  // There's no bar yet: it comes out as the link crosses the toolbar.
  for (const [row, count] of [[30, 1], [90, 2]] as const) {
    // The bar that came out for the first one has pushed the page down.
    await h.chrome.waitForTimeout(300)
    const [width, height] = await page.evaluate(() => [innerWidth, innerHeight] as const)
    const left = bounds.x + bounds.width - width
    const top = bounds.y + bounds.height - height
    x('mousemove', left + 80, top + row)
    await h.chrome.waitForTimeout(120)
    x('mousedown', 1)
    for (let i = 1; i <= 8; i++) {
      x('mousemove', left + 80 + i * 5, top + row - i * 8)
      await h.chrome.waitForTimeout(30)
    }
    x('mousemove', bounds.x + 500, bounds.y + 26)
    await h.chrome.waitForTimeout(150)
    x('mousemove', bounds.x + 505, bounds.y + 28)
    await expect(bar()).toBeVisible()
    const box = (await bar().boundingBox())!
    for (let i = 0; i < 4; i++) {
      x('mousemove', bounds.x + 600 + i * 6, Math.round(bounds.y + box.y + 14))
      await h.chrome.waitForTimeout(60)
    }
    x('mouseup', 1)
    await expect.poll(async () => (await bookmarks()).length).toBe(count)
  }
  expect((await bookmarks()).map(({ title, url }) => [title, url])).toEqual([
    ['Rename page', "javascript:document.title='It ran'"],
    ['Gamma, by its link', site.url('/gammapage?x=1')]
  ])
  await bar().getByRole('button', { name: 'Rename page' }).click()
  await expect(activeTab(h)).toContainText('It ran')
})
