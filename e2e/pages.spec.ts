import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { LOOK_PRESETS } from '../packages/shared/src/design'
import { go, launch, serveSite, setSetting, type Harness, type Site } from './app'

/** scTerra's own pages in the looks from sc://design, measured: what's cut short, what's off the edge, and what a page says when there's nothing for it to show. */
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

const look = (id: string, more: object = {}) => setSetting(h, { ...LOOK_PRESETS.find((one) => one.id === id)!.look, ...more })
const size = (width: number, height = 860) => h.app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]!.setSize(to[0]!, to[1]!), [width, height])
async function open(address: string): Promise<Page> {
  await go(h, address)
  const page = await h.page(address.split(/[?#]/)[0]!.replace(/\/$/, ''))
  await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'attached' })
  return page
}

test('the pages’ menu never scrolls sideways, as icons or in a narrow window', async () => {
  const page = await open('sc://history')
  const over = () => page.locator('.sc-sidebar').evaluate((menu) => Math.max(...[menu, ...menu.querySelectorAll('*')].filter((one) => /auto|scroll/.test(getComputedStyle(one).overflowX)).map((one) => one.scrollWidth - one.clientWidth), 0))
  await size(620)
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(700)
  expect(await over()).toBe(0)
  await size(1300)
  await setSetting(h, { pageNav: 'icons' })
  await expect(page.locator('html')).toHaveAttribute('data-page-nav', 'icons')
  expect(await over()).toBe(0)
})

test('Console, whose font is the widest, cuts no choice, menu or time short, and keeps small titles small', async () => {
  await look('console')
  // How far a choice's or a time's words go past the room for them, for each that's shown.
  const cut = (page: Page) =>
    page.evaluate(() => {
      const pen = new OffscreenCanvas(1, 1).getContext('2d')!
      return [...document.querySelectorAll<HTMLSelectElement | HTMLInputElement>('select, input[type="time"]')].flatMap((box) => {
        if (!box.checkVisibility()) return []
        const style = getComputedStyle(box)
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        const time = box instanceof HTMLInputElement
        const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (time ? 20 : 0)
        // Some languages have names longer than any choice is wide.
        const words = time ? ['08:00 PM'] : [...box.options].map((option) => option.text).filter((text) => text.length < 36)
        return words.filter((text) => pen.measureText(text).width > room + 1)
      })
    })
  let page: Page
  for (const part of ['browsing', 'privacy', 'tabs', 'search']) {
    page = await open(`sc://settings/#${part}`)
    await page.evaluate(() => document.fonts.ready)
    expect.soft([part, await cut(page)]).toEqual([part, []])
  }
  page = await open('sc://briefs')
  await page.getByRole('button', { name: 'New brief' }).click()
  await page.locator('input[type="time"]').waitFor()
  expect.soft(await cut(page)).toEqual([])

  await h.app.evaluate(() => {
    const { bookmarks } = (globalThis as unknown as { scbCore: { services: { bookmarks: { addGroup(name: string): string } } } }).scbCore.services
    bookmarks.addGroup('Work')
  })
  page = await open('sc://bookmarks')
  await page.getByRole('button', { name: /^More for/ }).first().click()
  await expect(page.getByRole('menu')).toBeVisible()
  const names = await page.getByRole('menu').locator('[data-row-name]').evaluateAll((rows) => rows.filter((row) => row.scrollWidth > row.clientWidth).map((row) => row.textContent))
  expect.soft(names).toEqual([])

  // Compact spacing makes a page's title smaller. scTerminal's was small already.
  const title = async (address: string) => (await open(address)).getByRole('heading', { level: 1 }).evaluate((heading) => getComputedStyle(heading).fontSize)
  expect(await title('sc://history')).toBe('30px')
  if (process.platform !== 'win32') {
    expect(await title('sc://terminal')).toBe('20px')
    await expect((await h.page('sc://terminal')).getByRole('main')).toBeVisible()
  }
})

test('on glass, what stays put while a page scrolls has the page’s own wash behind it', async () => {
  await look('glass')
  await h.app.evaluate(() => {
    const { history } = (globalThis as unknown as { scbCore: { services: { history: { recordVisit(url: string, title: string, at: number): void } } } }).scbCore.services
    for (let i = 0; i < 40; i++) history.recordVisit(`https://site${i}.example/`, `Page ${i}`, Date.now() - i * 5_000_000)
  })
  const page = await open('sc://history')
  await page.getByRole('link', { name: 'Page 0', exact: true }).waitFor()
  const stuck = () =>
    page.evaluate(() => {
      const wash = getComputedStyle(document.getElementById('root')!)
      return [...document.querySelectorAll<HTMLElement>('main *')].filter((one) => getComputedStyle(one).position === 'sticky' && getComputedStyle(one).backgroundColor !== 'rgba(0, 0, 0, 0)').map((one) => getComputedStyle(one).backgroundImage === wash.backgroundImage && getComputedStyle(one).backgroundAttachment.startsWith('fixed'))
    })
  await expect.poll(async () => (await stuck()).length).toBeGreaterThan(0)
  expect(new Set(await stuck())).toEqual(new Set([true]))
})

test('a look put on somewhere else is ticked on the Design page', async () => {
  const page = await open('sc://design')
  const looks = page.getByRole('radiogroup', { name: 'Ready-made looks' })
  await looks.getByRole('radio', { name: 'Pebble' }).click()
  await expect(looks.getByRole('radio', { name: 'Pebble' })).toHaveAttribute('aria-checked', 'true')
  await look('paper')
  await expect(looks.getByRole('radio', { name: 'Paper' })).toHaveAttribute('aria-checked', 'true')
  await expect(looks.getByRole('radio', { name: 'Pebble' })).toHaveAttribute('aria-checked', 'false')
})

test('an address that ends in something that isn’t a part still opens its page', async () => {
  for (const [address, title] of [['sc://settings/#%', 'General'], ['sc://design/#%', 'Looks'], ['sc://briefs/#%', 'Briefs']] as const) {
    await go(h, 'sc://newtab/')
    await go(h, address)
    const page = await h.page(address.slice(0, address.indexOf('/#')))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
  }
})

test('changing an address goes to its form, and another’s to that one', async () => {
  const page = await open('sc://passwords')
  await page.getByRole('radio', { name: /No master password/ }).check()
  await page.getByRole('button', { name: 'Create vault' }).click()
  const add = async (name: string) => {
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    const form = page.getByRole('form', { name: 'New details' })
    await form.getByRole('textbox').first().fill(name)
    await form.getByRole('button', { name: 'Save' }).click()
    await expect(form).toHaveCount(0)
  }
  await add('Sam One')
  await add('Sam Two')
  const first = page.getByRole('form', { name: 'Edit details' }).getByRole('textbox').first()
  for (const name of ['Sam One', 'Sam Two']) {
    await page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: 'Edit details' }).click()
    await expect(first).toHaveValue(name)
    await expect(first).toBeFocused()
  }
})

test('a private window says which pages it keeps nothing for, and its new tab leaves out their widgets', async () => {
  await h.close()
  const dir = mkdtempSync(join(tmpdir(), 'scterra-private-'))
  const widgets = ['search', 'briefs', 'reading', 'watching', 'focus', 'bookmarks'].map((id) => ({ id, size: 'full' }))
  writeFileSync(join(dir, 'seed.json'), JSON.stringify({ settings: { newTab: { widgets } }, bookmarks: [{ url: 'https://kept.example/', title: 'Kept' }] }))
  h = await launch(undefined, [`--private=${dir}`])
  const tab = await h.page('sc://newtab')
  await expect(tab.getByRole('link', { name: 'Kept' })).toBeVisible()
  for (const name of ['Briefs', 'Reading list', 'Watched pages', 'Focus timer']) await expect(tab.getByRole('region', { name })).toHaveCount(0)
  for (const [address, title, said] of [
    ['sc://briefs', 'Briefs', 'Private windows don’t keep briefs.'],
    ['sc://focus', 'Focus timer', 'The focus timer runs in your other windows, not in a private one.'],
    ['sc://stats', 'Focus stats', 'The focus timer runs in your other windows, not in a private one.'],
    ['sc://reading', 'Reading list', 'Private windows don’t keep a reading list.'],
    ['sc://highlights', 'Highlights', 'Private windows don’t keep highlights.'],
    ['sc://watching', 'Watched pages', 'Private windows don’t watch pages.']
  ] as const) {
    const page = await open(address)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    await expect(page.getByText(said)).toBeVisible()
  }
})

test('an article with a long line of code keeps to its column in reader view', async () => {
  const words = '<p>' + 'Words of the article, which goes on for a while. '.repeat(20) + '</p>'
  site = await serveSite({ '/article': `<!doctype html><title>Harbours</title><article><h1>Harbours</h1>${words}<pre><code>${'const tide = 1; '.repeat(20)}</code></pre>${words}</article>` })
  await setSetting(h, { httpsOnly: false })
  await go(h, site.url('/article'))
  await h.chrome.getByRole('button', { name: /reader/i }).first().click()
  const reader = await h.page('sc://reader')
  await reader.locator('pre').waitFor()
  const past = () => reader.evaluate(() => Math.max(...[...document.querySelectorAll('main p, main pre')].map((one) => one.getBoundingClientRect().right)) - document.querySelector('main')!.getBoundingClientRect().right)
  expect(await past()).toBeLessThanOrEqual(0)
})

test('the page for one that didn’t load has the look’s buttons', async () => {
  await look('paper')
  await go(h, 'http://127.0.0.1:9/')
  const button = (await h.page('sc://error')).getByRole('button', { name: 'Try again' })
  await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(button).not.toHaveCSS('box-shadow', 'none')
})

test('in the system’s own colours, switches and what’s chosen still show', async () => {
  const page = await open('sc://settings/#tabs')
  await page.emulateMedia({ forcedColors: 'active' })
  const fill = (name: string) => page.locator(name).first().evaluate((one) => getComputedStyle(one).backgroundColor)
  const knob = await page.getByRole('switch', { checked: false }).first().evaluate((one) => [getComputedStyle(one, '::after').backgroundColor, getComputedStyle(one).backgroundColor])
  expect(knob[0]).not.toBe(knob[1])
  expect(await fill('.sc-switch[aria-checked="true"]')).not.toBe(await fill('.sc-switch[aria-checked="false"]'))
  expect(await fill('.sc-nav-item--sub[aria-current]')).not.toBe(await fill('.sc-nav-item--sub:not([aria-current])'))
})
