import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator } from '@playwright/test'
import { activeTab, launch, newProfile, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** The new sidebar, an experiment at sc://flags (1.2.1). Everything here is off without its flag. */

let h: Harness
let site: Site | undefined

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  site = undefined
})

const PAGES = ['Alpha', 'Beta', 'Gamma', 'Delta']
async function open(settings: Record<string, unknown> = {}, flags = ['new-sidebar']) {
  const profile = newProfile()
  writeFileSync(join(profile, 'flags.json'), JSON.stringify(flags))
  h = await launch(profile)
  site = await serveSite(Object.fromEntries(PAGES.map((name) => [`/${name.toLowerCase()}`, titled(name, '<p>Words to read.</p>'.repeat(40))])))
  await setSetting(h, { tabLayout: 'vertical', ...settings })
}
/** Opens these pages and closes the new tab scTerra started with. Returns their ids by name. */
async function pages(...names: string[]) {
  const [first] = (await state()).tabs
  const ids: Record<string, number> = {}
  for (const name of names) {
    ids[name] = await h.app.evaluate((_, url) => (globalThis as any).scbTabs.create(url) as number, site!.url(`/${name.toLowerCase()}`))
    await expect(activeTab(h)).toContainText(name)
  }
  await h.app.evaluate((_, id) => (globalThis as any).scbTabs.close(id), first!.id)
  await expect.poll(async () => (await state()).tabs.length).toBe(names.length)
  return ids
}
interface Shown {
  id: number
  title: string
  pinned: boolean
  group: string | null
  workspace: string
}
const state = () => h.app.evaluate(() => (globalThis as any).scbTabs.snapshot() as { activeId: number; activeWorkspace: string; tabs: Shown[] })
const sidebar = () => h.chrome.getByTestId('new-sidebar')
const tab = (name: string) => sidebar().getByRole('tab', { name: new RegExp(name) })
const list = (name: string) => sidebar().getByRole('toolbar', { name: 'Lists' }).getByRole('button', { name })
const panel = (name: string) => sidebar().getByRole('region', { name, exact: true })
const twoMore = () =>
  h.app.evaluate(() => {
    const { scbTabs } = globalThis as any
    scbTabs.setWorkspaces([...scbTabs.workspaceList(), { id: 'uni', name: 'University', focus: false }, { id: 'home', name: 'Home', focus: false }])
  })
/** Drags with the mouse, as a person does: the places to drop on only show once it has begun. */
async function drag(from: Locator, to: () => Locator) {
  await settled()
  await from.hover()
  await h.chrome.mouse.down()
  const start = (await from.boundingBox())!
  await h.chrome.mouse.move(start.x + 40, start.y + 24, { steps: 4 })
  const target = to()
  await expect(target).toBeVisible()
  const box = (await target.boundingBox())!
  await h.chrome.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
  await h.chrome.mouse.up()
  // However it ended, the page it was opened over is back.
  await expect.poll(() => h.app.evaluate(() => (globalThis as any).scbTabs.resizing)).toBe(false)
  await expect(h.chrome.getByTestId('pin-drop')).toHaveCount(0)
}

test('it comes with its flag, and folds to the usual rail', async () => {
  await open({}, [])
  await expect(h.chrome.getByRole('complementary', { name: 'Sidebar' })).toBeVisible()
  await expect(sidebar()).toHaveCount(0)
  await h.close()
  await open()
  await expect(sidebar()).toBeVisible()
  await expect(list('Today')).toBeVisible()
  await sidebar().getByRole('button', { name: 'Collapse tabs' }).click()
  await expect(sidebar()).toHaveCount(0)
  await h.chrome.getByRole('button', { name: 'Expand tabs' }).click()
  await expect(sidebar()).toBeVisible()
})

test('a group is a card that folds, keeps its open tab and takes new tabs', async () => {
  await open()
  const ids = await pages('Alpha', 'Beta', 'Gamma')
  await h.app.evaluate((_, { a, b }) => (globalThis as any).scbTabs.setGroup([a, b], 'Essay'), { a: ids.Alpha!, b: ids.Beta! })
  const card = sidebar().locator('[data-group-card="Essay"]')
  await expect(card.getByRole('tab')).toHaveCount(2)
  await expect(card.getByRole('tab', { name: /Gamma/ })).toHaveCount(0)
  await tab('Beta').click()
  await card.getByRole('button', { name: 'Essay group, 2 tabs' }).click()
  await expect(card.getByRole('tab')).toHaveText([/Beta/])
  await card.hover()
  await card.getByRole('button', { name: 'New tab in Essay' }).click()
  // It unfolds for the new one, which goes at the group's end.
  await expect(card.getByRole('tab')).toHaveCount(3)
  expect((await state()).tabs.map(({ group }) => group)).toEqual(['Essay', 'Essay', 'Essay', null])
  await card.getByRole('button', { name: 'Essay group, 3 tabs' }).dblclick()
  await card.getByRole('textbox', { name: 'Group name' }).fill('Reef')
  await h.chrome.keyboard.press('Enter')
  await expect(sidebar().locator('[data-group-card="Reef"]').getByRole('tab')).toHaveCount(3)
})

test('dropping a tab pins it, unpins it, saves it for later and bookmarks it once', async () => {
  await open()
  await pages('Alpha', 'Beta', 'Gamma')
  const pin = () => h.chrome.getByTestId('pin-drop')
  await drag(tab('Beta'), pin)
  await expect.poll(async () => (await state()).tabs.map((one) => [one.title, one.pinned])).toEqual([['Beta', true], ['Alpha', false], ['Gamma', false]])
  await expect(sidebar().getByTestId('pinned-tiles').getByRole('tab')).toHaveCount(1)
  // Then onto the tiles themselves, and back out again.
  await drag(tab('Gamma'), () => sidebar().getByTestId('pinned-tiles'))
  await expect(sidebar().getByTestId('pinned-tiles').getByRole('tab')).toHaveCount(2)
  await drag(tab('Beta'), pin)
  await expect(sidebar().getByTestId('pinned-tiles').getByRole('tab')).toHaveCount(1)

  await drag(tab('Alpha'), () => list('Reading list'))
  const saved = () => h.chrome.evaluate(() => window.scb.invoke('reading:list') as Promise<{ title: string }[]>)
  await expect.poll(async () => (await saved()).map(({ title }) => title)).toEqual(['Alpha'])
  // The tab is still there: saving isn't closing.
  await expect(tab('Alpha')).toBeVisible()

  const marked = () => h.chrome.evaluate(() => window.scb.invoke('bookmarks:list') as Promise<{ title: string }[]>)
  await drag(tab('Alpha'), () => list('Bookmarks'))
  await expect.poll(async () => (await marked()).map(({ title }) => title)).toEqual(['Alpha'])
  // Again changes nothing, where the star would have taken it away.
  await drag(tab('Alpha'), () => list('Bookmarks'))
  await h.chrome.waitForTimeout(200)
  expect(await marked()).toHaveLength(1)
})

/** Rows glide to their places, so where one is only holds once they're there. */
const settled = () => expect.poll(() => sidebar().evaluate((box) => box.getAnimations({ subtree: true }).filter((one) => one.playState === 'running').length)).toBe(0)

test('a tab dropped on a folded group’s name goes into it', async () => {
  await open()
  const ids = await pages('Alpha', 'Beta', 'Gamma')
  await h.app.evaluate((_, { a, b }) => (globalThis as any).scbTabs.setGroup([a, b], 'Essay'), { a: ids.Alpha!, b: ids.Beta! })
  const card = sidebar().locator('[data-group-card="Essay"]')
  await card.getByRole('button', { name: 'Essay group, 2 tabs' }).click()
  await expect(card.getByRole('tab')).toHaveCount(0)
  await settled()
  await drag(tab('Gamma'), () => card.getByTestId('group-head'))
  await expect.poll(async () => (await state()).tabs.map(({ group }) => group)).toEqual(['Essay', 'Essay', 'Essay'])
})

test('a tab dragged into a group’s card and let go there ends the drag, though its row was drawn anew', async () => {
  await open()
  const ids = await pages('Alpha', 'Beta', 'Gamma', 'Delta')
  await h.app.evaluate((_, { a, b }) => (globalThis as any).scbTabs.setGroup([a, b], 'Essay'), { a: ids.Alpha!, b: ids.Beta! })
  const card = sidebar().locator('[data-group-card="Essay"]')
  await expect(card.getByRole('tab')).toHaveCount(2)
  await settled()
  const box = async (name: string) => (await tab(name).boundingBox())!
  const [from, to] = [await box('Delta'), await box('Beta')]
  await h.chrome.mouse.move(from.x + 60, from.y + 18)
  await h.chrome.mouse.down()
  await h.chrome.mouse.move(from.x + 80, from.y + 24, { steps: 4 })
  await expect(h.chrome.getByTestId('pin-drop')).toBeVisible()
  await h.chrome.mouse.move(to.x + 80, to.y + 6, { steps: 8 })
  // A real pointer goes on saying it's there; this one only does when it moves.
  await h.chrome.mouse.move(to.x + 84, to.y + 6, { steps: 4 })
  await expect(card.getByRole('tab')).toHaveCount(3)
  await h.chrome.mouse.up()
  await h.chrome.mouse.move(to.x + 90, to.y + 12, { steps: 5 })
  await expect(h.chrome.getByTestId('pin-drop')).toHaveCount(0)
  await expect.poll(() => h.app.evaluate(() => (globalThis as any).scbTabs.resizing)).toBe(false)
  expect((await state()).tabs.map(({ title, group }) => `${title} ${group}`)).toEqual(['Alpha Essay', 'Delta Essay', 'Beta Essay', 'Gamma null'])
})

test('a tab dropped on another workspace goes there, and the one that was open comes back', async () => {
  await open()
  const ids = await pages('Alpha', 'Beta', 'Gamma')
  await twoMore()
  const marks = sidebar().getByRole('toolbar', { name: 'Workspaces' })
  await expect(marks.getByRole('button')).toHaveCount(3)
  await tab('Alpha').click()
  await drag(tab('Gamma'), () => marks.getByRole('button', { name: 'University' }))
  await expect.poll(async () => (await state()).tabs.map(({ title }) => title)).toEqual(['Alpha', 'Beta'])
  expect((await state()).activeId).toBe(ids.Alpha)
  await marks.getByRole('button', { name: 'University' }).click()
  await expect(tab('Gamma')).toBeVisible()
  await expect(sidebar().getByRole('button', { name: /^University: switch/ })).toBeVisible()
})

test('its name opens a menu of every workspace, and of one more', async () => {
  await open()
  await twoMore()
  const overlay = await h.overlay()
  const name = () => sidebar().getByRole('button', { name: /switch, edit or add a workspace/ })
  await name().click()
  await expect(overlay.getByRole('menu').first()).toBeVisible()
  await expect(overlay.getByRole('menuitemradio')).toHaveText([/Personal/, /University/, /Home/])
  await overlay.getByRole('menuitemradio', { name: /Home/ }).click()
  await expect.poll(async () => (await state()).activeWorkspace).toBe('home')
  await name().click()
  await overlay.getByRole('menuitem', { name: 'New workspace…' }).click()
  await expect(overlay.getByRole('textbox').first()).toBeVisible()
})

test('two fingers across it go from one workspace to the next, once a swipe', async () => {
  await open()
  await pages('Alpha')
  await twoMore()
  const at = async () => (await state()).activeWorkspace
  const swipe = async (by: number) => {
    await sidebar().hover({ position: { x: 100, y: 300 } })
    for (let i = 0; i < 14; i++) await h.chrome.mouse.wheel(by, 0)
    await h.chrome.waitForTimeout(400)
  }
  await swipe(30)
  expect(await at()).toBe('uni')
  await swipe(30)
  expect(await at()).toBe('home')
  // There's none after the last, and scrolling up or down is only scrolling.
  await swipe(30)
  expect(await at()).toBe('home')
  await h.chrome.mouse.wheel(0, 400)
  await h.chrome.waitForTimeout(250)
  await swipe(-30)
  expect(await at()).toBe('uni')
})

test('its lists open in the tabs’ place: history to search, chats, and Escape back', async () => {
  await open()
  await pages('Alpha', 'Beta')
  await list('History').click()
  await expect(sidebar().getByRole('tablist')).toHaveCount(0)
  await expect(panel('History').getByRole('button', { name: /Alpha/ })).toBeVisible()
  await panel('History').getByRole('searchbox', { name: 'Find in history' }).fill('beta')
  await expect(panel('History').getByRole('button', { name: /Alpha/ })).toHaveCount(0)
  await panel('History').getByRole('button', { name: /Beta/ }).click()
  // It opens as a tab, and the list stays for the next.
  await expect.poll(async () => (await state()).tabs.length).toBe(3)
  await expect(panel('History')).toBeVisible()
  await panel('History').getByRole('searchbox').press('Escape')
  await expect(panel('History').getByRole('searchbox')).toHaveValue('')
  await panel('History').getByRole('searchbox').press('Escape')
  await expect(sidebar().getByRole('tab')).toHaveCount(3)

  await list('Chats').click()
  await expect(panel('Chats').getByRole('button', { name: 'New chat' })).toBeVisible()
  await list('Chats').click()
  await expect(sidebar().getByRole('tablist')).toBeVisible()
})

test('Today brings back the tab that was pressed, even once another has closed', async () => {
  await open()
  const ids = await pages('Alpha', 'Beta', 'Gamma', 'Delta')
  await h.chrome.evaluate((id) => window.scb.invoke('reading:add-tab', id), ids.Delta!)
  await h.app.evaluate((_, id) => (globalThis as any).scbTabs.close(id), ids.Alpha!)
  await list('Today').click()
  const today = panel('Today')
  await expect(today.getByRole('region', { name: 'Focus timer' })).toBeVisible()
  await expect(today.getByText('To read')).toBeVisible()
  await expect(today.getByRole('button', { name: /Alpha/ })).toBeVisible()
  // Closed at the same moment as the press: Alpha is one further back by the time it's asked for.
  await h.chrome.evaluate(async (id) => {
    const { closed } = (await window.scb.invoke('sidebar:today')) as { closed: { key: string }[] }
    await window.scb.invoke('tabs:close', id)
    await window.scb.invoke('sidebar:bring-back', closed[0]!.key)
  }, ids.Beta!)
  await expect.poll(async () => (await state()).tabs.map(({ title }) => title).toSorted()).toEqual(['Alpha', 'Delta', 'Gamma'])
  // And the list has caught up.
  await expect(today.getByRole('button', { name: /Beta/ })).toBeVisible()
  await today.getByRole('button', { name: /Beta/ }).click()
  await expect.poll(async () => (await state()).tabs.length).toBe(4)
})

test('hidden and brought out again it’s where it was, and at its narrowest nothing is cut off', async () => {
  await open({ sidebarWidth: 180 })
  await pages('Alpha', 'Beta')
  await twoMore()
  const past = () =>
    sidebar().evaluate((box) => {
      const edge = box.parentElement!.getBoundingClientRect().right
      return [...box.querySelectorAll('button, input')].filter((one) => one.getBoundingClientRect().right > edge + 0.5 || one.getBoundingClientRect().width < 20).map((one) => one.getAttribute('aria-label'))
    })
  expect(await past()).toEqual([])
  await list('Reading list').click()
  expect(await past()).toEqual([])
  await setSetting(h, { sidebarAutoHide: true })
  await expect(sidebar()).toHaveCount(0)
  await h.chrome.getByTestId('sidebar-edge').dispatchEvent('mouseover')
  await expect(panel('Reading list')).toBeVisible()
})
