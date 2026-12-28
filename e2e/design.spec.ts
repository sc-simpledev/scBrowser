import { expect, test, type Page } from '@playwright/test'
import { DEFAULT_LOOK, LOOK_KEYS, LOOK_PRESETS } from '../packages/shared/src/design'
import { activeTab, go, launch, newProfile, serveSite, setSetting, shortcut, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site | null = null

test.beforeEach(async () => {
  h = await launch()
})
test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site?.server.close()
  site = null
})

const settings = () => h.chrome.evaluate(() => window.scb.invoke('settings:get'))
const root = (page: Page) => page.locator('html')
async function design(part = 'looks'): Promise<Page> {
  await go(h, `sc://design/#${part}`)
  const page = await h.page('sc://design')
  await page.getByRole('heading', { level: 1 }).waitFor()
  return page
}
const preset = (id: string) => LOOK_PRESETS.find((one) => one.id === id)!

test('a look reaches the browser, its popups and every open page at once, and Undo puts back what was there', async () => {
  await setSetting(h, { uiButtons: 'pill', ownAccent: '#8a3ffc' })
  await go(h, 'sc://history')
  const history = await h.page('sc://history')
  await h.chrome.evaluate(() => window.scb.invoke('tabs:create', 'sc://design/'))
  const page = await h.page('sc://design')
  const looks = page.getByRole('radiogroup', { name: 'Ready-made looks' })
  // A look of one's own is none of these.
  await expect(looks.locator('[aria-checked="true"]')).toHaveCount(0)
  await looks.getByRole('radio', { name: 'Paper' }).click()
  await expect(looks.getByRole('radio', { name: 'Paper' })).toHaveAttribute('aria-checked', 'true')
  for (const shown of [page, history, h.chrome, await h.overlay()]) {
    await expect(root(shown)).toHaveAttribute('data-font', 'newsreader')
    await expect(root(shown)).toHaveAttribute('data-buttons', 'outlined')
    await expect(root(shown)).toHaveAttribute('data-accent', 'ember')
  }
  await looks.getByRole('radio', { name: 'Console' }).click()
  // Two looks later, Undo is still what was there before the first.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(root(h.chrome)).toHaveAttribute('data-accent', 'own')
  await expect(root(h.chrome)).toHaveAttribute('data-buttons', 'pill')
  await expect(root(h.chrome)).not.toHaveAttribute('data-font')
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  expect(await settings()).toMatchObject({ uiButtons: 'pill', ownAccent: '#8a3ffc', uiFont: 'familjen' })
})

test('a ready-made look leaves the theme, the tabs and what is on a new tab alone, and scSpace leaves no mark at all', async () => {
  await setSetting(h, { theme: 'dark', tabLayout: 'horizontal', newTab: { name: 'Sam', notes: 'Milk', links: [{ title: 'One', url: 'https://one.example/' }] } })
  const before = await settings()
  const page = await design()
  const looks = page.getByRole('radiogroup', { name: 'Ready-made looks' })
  await looks.getByRole('radio', { name: 'Glass' }).click()
  await expect(root(h.chrome)).toHaveAttribute('data-panels', 'glass')
  const after = await settings()
  const changed = (Object.keys(after) as (keyof typeof after)[]).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]))
  for (const key of changed) expect(LOOK_KEYS).toContain(key)
  await looks.getByRole('radio', { name: 'scSpace' }).click()
  await expect(root(h.chrome)).not.toHaveAttribute('data-panels')
  const marks = await root(h.chrome).evaluate((element) => element.getAttributeNames().filter((name) => name.startsWith('data-')).sort())
  expect(marks).toEqual(['data-accent', 'data-platform', 'data-theme', 'data-top'])
  await expect(root(h.chrome)).toHaveAttribute('data-accent', 'teal')
})

test('a look can be saved by name, put back on, saved over and deleted', async () => {
  await setSetting(h, { uiCorners: 'square', accent: 'iris' })
  const page = await design()
  const name = page.getByRole('textbox', { name: 'Name for this look' })
  await expect(page.getByRole('button', { name: 'Save this look' })).toBeDisabled()
  await name.fill('Mine')
  await name.press('Enter')
  const mine = page.getByRole('button', { name: 'Put on Mine' })
  await expect(mine).toHaveAttribute('aria-pressed', 'true')
  await expect(name).toHaveValue('')
  await page.getByRole('radio', { name: 'Pebble' }).click()
  await expect(mine).toHaveAttribute('aria-pressed', 'false')
  await mine.click()
  await expect(root(h.chrome)).toHaveAttribute('data-corners', 'square')
  await expect(root(h.chrome)).toHaveAttribute('data-accent', 'iris')

  await page.getByRole('radio', { name: 'Console' }).click()
  await name.fill('Mine')
  await page.getByRole('button', { name: 'Save over it' }).click()
  await expect.poll(async () => (await settings()).savedLooks).toEqual([{ name: 'Mine', look: preset('console').look }])
  await page.getByRole('button', { name: 'Delete Mine' }).click()
  await page.getByRole('button', { name: /^Delete\?/ }).click()
  await expect(mine).toHaveCount(0)
  expect((await settings()).savedLooks).toEqual([])
})

test('every choice on its own is drawn, and kept', async () => {
  test.setTimeout(60_000)
  const page = await design('text')
  const nav = page.getByRole('navigation', { name: 'Browser pages' })
  for (const [part, group, name, mark, value] of [
    ['Font', 'Font', 'Nunito', 'data-font', 'nunito'],
    ['Shapes', 'Buttons', 'Raised', 'data-buttons', 'raised'],
    ['Shapes', 'Corners', 'Round', 'data-corners', 'round'],
    ['Icons', 'Icons', 'Line', 'data-icons', 'line'],
    ['Panels and pages', 'Panels and popups', 'Gradient', 'data-panels', 'gradient'],
    ['Panels and pages', 'Spacing', 'Compact', 'data-spacing', 'compact'],
    ['New tab', 'Layout', 'Quiet', 'data-newtab-layout', 'quiet'],
    ['Assistant', 'Assistant', 'Bubbles', 'data-assistant', 'bubbles'],
    ['Briefs', 'Briefs', 'Newspaper', 'data-brief', 'newspaper']
  ] as const) {
    // The assistant and briefs have pages of their own further down, by the same names.
    await nav.getByRole('link', { name: part, exact: true }).first().click()
    await page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true }).click()
    await expect(root(h.chrome)).toHaveAttribute(mark, value)
    await expect(root(page)).toHaveAttribute(mark, value)
  }
  // The fonts are in the app, and only the one picked is fetched.
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter(({ status }) => status === 'loaded').map(({ family }) => family.replace(/"/g, '')))).toContain('sc Nunito')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('h1')!).fontFamily)).toContain('sc Nunito')
})

test('a look is there from the first frame after a restart', async () => {
  const profile = newProfile()
  await h.close()
  h = await launch(profile)
  await setSetting(h, { ...preset('pebble').look, theme: 'dark' })
  await go(h, 'sc://history')
  await h.page('sc://history')
  await h.close()
  h = await launch(profile)
  // As the page's scripts first run, well before settings have been asked for.
  const first = await h.app.evaluate(async ({ webContents }) => {
    const page = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('sc://'))!
    page.reload()
    return new Promise<string>((resolve) => page.once('dom-ready', () => void page.executeJavaScript('JSON.stringify({ ...document.documentElement.dataset })').then(resolve)))
  })
  expect(JSON.parse(first)).toMatchObject({ theme: 'dark', accent: 'rose', buttons: 'pill', font: 'nunito', tint: '' })
})

test('sc:design, sc:appearance and the old Appearance in Settings all open Design', async () => {
  for (const address of ['sc:design', 'sc:appearance', 'sc://settings/#appearance']) {
    await go(h, 'sc://history')
    await expect(activeTab(h)).toContainText('History')
    await go(h, address)
    await expect(activeTab(h)).toContainText('Design')
    const page = await h.page('sc://design')
    await expect(page.getByRole('heading', { name: 'Looks', level: 1 })).toBeVisible()
  }
  // From Settings, already open, as well.
  await go(h, 'sc://settings/')
  const open = await h.page('sc://settings')
  await expect(open.getByRole('heading', { name: 'General', level: 1 })).toBeVisible()
  await go(h, 'sc://settings/#appearance')
  await expect(activeTab(h)).toContainText('Design')
})

test('a colour of one’s own is taken by its hue, a grey stays grey, and picking one of scTerra’s lets go of it', async () => {
  const page = await design('colour')
  const tint = page.getByRole('radiogroup', { name: 'Tint colour' })
  await tint.getByRole('radio', { name: 'Your own colour' }).click()
  await page.getByRole('textbox', { name: 'Colour code' }).fill('#d9480f')
  await expect.poll(async () => (await settings()).ownAccent).toBe('#d9480f')
  await expect(root(h.chrome)).toHaveAttribute('data-accent', 'own')
  const hue = Number(await root(h.chrome).evaluate((element) => element.style.getPropertyValue('--sc-own-hue')))
  expect(hue).toBeGreaterThan(35)
  expect(hue).toBeLessThan(50)
  await page.getByRole('button', { name: /^Reset Tint colour/ }).click()
  await expect(root(h.chrome)).toHaveAttribute('data-accent', 'teal')
  await tint.getByRole('radio', { name: 'Graphite' }).click()
  await expect(root(h.chrome)).toHaveAttribute('data-accent', 'grey')
  await tint.getByRole('radio', { name: 'Forest' }).click()
  await expect(root(h.chrome)).toHaveAttribute('data-accent', 'forest')
  expect(await settings()).toMatchObject({ accent: 'forest', ownAccent: '' })
  expect(await root(h.chrome).evaluate((element) => element.style.getPropertyValue('--sc-own-hue'))).toBe('')
})

test('what isn’t a look is refused, and websites are told nothing of the one in use', async () => {
  await setSetting(h, { uiFont: 'comic', uiPanels: '"><script>', ownAccent: 'red', pageNav: 7, savedLooks: [{ name: 'Bad', look: { accent: { teal: 1 } } }] })
  expect(await settings()).toMatchObject({ ...DEFAULT_LOOK, savedLooks: [] })
  site = await serveSite({ '/': titled('A website') })
  await setSetting(h, { ...preset('aurora').look, httpsOnly: false })
  await go(h, site.url('/'))
  await expect(activeTab(h)).toContainText('A website')
  const page = await h.page(site.url('/'))
  await setSetting(h, preset('paper').look)
  await expect(root(h.chrome)).toHaveAttribute('data-font', 'newsreader')
  expect(await page.evaluate(() => [document.documentElement.getAttributeNames(), document.documentElement.getAttribute('style'), Object.keys(window).filter((key) => /^scb/.test(key))])).toEqual([[], null, []])
})

test('words stay readable on every tint and gradient, light and dark', async () => {
  test.setTimeout(90_000)
  await go(h, 'sc://design/#colour')
  const page = await h.page('sc://design')
  await page.getByRole('heading', { level: 1 }).waitFor()
  const measure = () =>
    page.evaluate(() => {
      const ink = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
      const paint = document.createElement('i')
      document.body.append(paint)
      const light = (colour: string) => {
        paint.style.color = ''
        paint.style.color = colour
        ink.clearRect(0, 0, 1, 1)
        ink.fillStyle = getComputedStyle(paint).color
        ink.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...ink.getImageData(0, 0, 1, 1).data].map((part) => part / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const contrast = (words: string, under: string) => {
        const [low, high] = [light(words), light(under)].sort((a, b) => a - b)
        return (high! + 0.05) / (low! + 0.05)
      }
      const token = (name: string) => `var(--sc-${name})`
      const turned = (name: string, by: number) => `oklch(from var(--sc-${name}) l c calc(h + ${by}))`
      const pairs: [string, string, string][] = [
        ['ink', token('ink'), token('page')],
        ['quiet words', token('ink-2'), token('page')],
        ['quiet words on a panel', token('ink-2'), token('panel')],
        ['quiet words on soft', token('ink-2'), token('soft')],
        ['the nav', token('ink-nav'), token('sidebar')],
        ['links', token('accent-ink'), token('page')],
        ['links on a panel', token('accent-ink'), token('panel')],
        ['the main button', token('on-accent'), token('accent')],
        ['what is on', token('on-accent-soft'), token('accent-soft')],
        ['a gradient button, one end', token('on-accent'), turned('accent', -22)],
        ['a gradient button, the other', token('on-accent'), turned('accent', 38)],
        ['a gradient button pointed at, one end', token('on-accent'), turned('accent-hover', -22)],
        ['a gradient button pointed at, the other', token('on-accent'), turned('accent-hover', 38)],
        ['quiet words on a gradient panel', token('ink-2'), 'color-mix(in oklab, var(--sc-accent) 13%, var(--sc-panel))'],
        ['quiet words on the wash behind glass', token('ink-2'), 'color-mix(in oklab, var(--sc-accent) 20%, var(--sc-page))']
      ]
      const found = pairs.map(([what, words, under]) => [what, Math.round(contrast(words, under) * 100) / 100] as const).filter(([, ratio]) => ratio < 4.5)
      paint.remove()
      return found
    })
  const tints = [...['teal', 'ember', 'ocean', 'forest', 'iris', 'rose'].map((accent) => ({ accent, ownAccent: '' })), ...['#6b7078', '#ff0000', '#ffee00', '#00ff66', '#00e5ff', '#0011ff', '#ff00dd', '#ffffff', '#000000'].map((ownAccent) => ({ accent: 'teal', ownAccent }))]
  for (const theme of ['light', 'dark'])
    for (const tint of tints) {
      await setSetting(h, { theme, ...tint })
      await expect(root(page)).toHaveAttribute('data-theme', theme)
      if (!tint.ownAccent) await expect(root(page)).toHaveAttribute('data-accent', tint.accent)
      await page.waitForTimeout(60)
      expect.soft([theme, tint.ownAccent || tint.accent, await measure()]).toEqual([theme, tint.ownAccent || tint.accent, []])
    }
})

test('Ctrl K puts on a look, and finds Design', async () => {
  await shortcut(h, 'k')
  const overlay = await h.overlay()
  const box = overlay.getByRole('combobox', { name: 'Type a command' })
  await box.fill('look paper')
  await overlay.getByRole('option', { name: 'Look: Paper' }).click()
  await expect(root(h.chrome)).toHaveAttribute('data-font', 'newsreader')
  await shortcut(h, 'k')
  await box.fill('appearance')
  await overlay.getByRole('option', { name: /^Design/ }).first().click()
  await expect(activeTab(h)).toContainText('Design')
})

test('the widest font and the bar along the top fit a narrow window', async () => {
  await setSetting(h, { uiFont: 'mono', pageNav: 'top' })
  const size = (width: number) => h.app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]!.setSize(to, 860), width)
  const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  await size(760)
  for (const address of ['sc://settings', 'sc://design', 'sc://bookmarks']) {
    await go(h, address)
    const page = await h.page(address)
    // Tools comes last, and is on a row of its own here.
    await expect(page.getByRole('button', { name: 'Tools' })).toBeInViewport({ ratio: 1 })
    expect(await over(page)).toBe(0)
  }
  await size(1480)
  await go(h, 'sc://assistant/?mode=code')
  const code = await h.page('sc://assistant')
  await expect(code.getByRole('button', { name: 'Hide the session panel' }).last()).toBeInViewport({ ratio: 1 })
  expect(await over(code)).toBe(0)
})
