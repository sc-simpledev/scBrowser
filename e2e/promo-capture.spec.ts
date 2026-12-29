import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { DEFAULT_LOOK, LOOK_PRESETS } from '../packages/shared/src/design'
import { go, omnibox, setSetting } from './app'
import { ARTICLES, openShowcase, VPN_LINKS, type Showcase } from './showcase'

/**
 * What the film (`promo/`) is cut from: scTerra photographed state by state, a picture for every
 * letter typed and every few words of a reply, so the film can play them back at any speed.
 * Each test needs a display of its own (Xvfb, 2880x1800x24), so run them apart:
 *   DISPLAY=:97 SCB_PROMO_OUT=<folder> SCB_SERIF=<woff2> npx playwright test e2e/promo-capture.spec.ts -g browse
 */
test.skip(!process.env.SCB_PROMO_OUT, 'Run by hand with SCB_PROMO_OUT=<folder>')
const OUT = process.env.SCB_PROMO_OUT ?? join(tmpdir(), 'scb-promo')
if (process.env.SCB_PROMO_OUT) mkdirSync(join(OUT, 'looks'), { recursive: true })

let show: Showcase
test.afterEach(async () => await show?.close())
test.setTimeout(170_000)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Numbered pictures for one part of the film. */
function part(name: string) {
  const folder = join(OUT, name)
  mkdirSync(folder, { recursive: true })
  let n = 0
  return async (pause = 60) => {
    await wait(pause)
    show.snap(join(folder, `${String(n++).padStart(3, '0')}.png`))
  }
}

type Bridge = { scbInternal: { invoke(channel: string, ...args: unknown[]): Promise<unknown> } }
const invoke = (page: Page, channel: string, ...args: unknown[]) => page.evaluate(([name, rest]) => (window as unknown as Bridge).scbInternal.invoke(name as string, ...(rest as unknown[])), [channel, args] as const)

/** Types a few letters at a time, with a picture after each. */
async function typeOut(page: Page, text: string, snap: (pause?: number) => Promise<void>, by = 1) {
  for (let i = 0; i < text.length; i += by) {
    await page.keyboard.insertText(text.slice(i, i + by))
    await snap()
  }
}

/** A reply in pieces of a few words, so it can be photographed as it arrives. */
const pieces = (text: string, size: number) => (text.match(new RegExp(`(?:\\S+\\s*){1,${size}}`, 'g')) ?? [text])

test('browse: an address, an article, and a summary that points back at it', async () => {
  show = await openShowcase()
  const { h, main, mock, url } = show
  for (const path of [ARTICLES[1]!.path, ARTICLES[2]!.path]) await main((g, address: string) => g.scbTabs.create(address, { activate: false }), url(path))
  await main((g) => g.scbTabs.activate(g.scbTabs.snapshot().tabs[0].id))
  await wait(1500)
  let snap = part('address')
  await snap(300)
  await omnibox(h).click()
  await omnibox(h).fill('')
  await snap(300)
  await typeOut(h.chrome, 'fieldnotes.example/island', snap)
  await omnibox(h).press('Enter')
  await expect(h.chrome.getByRole('tab').first()).toContainText('island')
  await snap(1200)

  snap = part('summary')
  await snap()
  await h.chrome.getByRole('button', { name: 'Assistant', exact: true }).click()
  const panel = h.chrome.getByRole('complementary', { name: 'Assistant' })
  const composer = panel.getByRole('textbox', { name: 'Message the assistant' })
  await composer.click()
  await snap(500)
  await typeOut(h.chrome, 'Summarise this page', snap)
  mock.reply = pieces(
    '**The island nobody charts** follows a day on an abandoned northern shore.\n\n- A weather station still reports every hour, to an office that has closed [1: "The old weather station still reports every hour"]\n- The keeper’s logbook ends mid-sentence in 1987 [1: "ends mid-sentence in 1987"]\n- The charts miss a reef, and a bay that is deeper than anyone wrote down [1: "a reef the survey missed"]\n\nPutting it right would take one boat and two calm days.',
    2
  )
  mock.pace = () => snap(110)
  await composer.press('Enter')
  await expect(panel.getByText('two calm days')).toBeVisible({ timeout: 60_000 })
  mock.pace = null
  await snap(900)
  await h.chrome.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await snap(300)

  // The place it cites, found on the page. The scroll there is played again in steps, slowly enough to photograph.
  snap = part('cited')
  const article = await h.page(url('/island'))
  await panel.getByRole('button', { name: /1987/ }).click()
  await wait(1500)
  const there = await article.evaluate(() => scrollY)
  const steps = 30
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    await article.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), Math.round(there * t * t * (3 - 2 * t)))
    await snap(50)
  }
})

const report = {
  title: 'Coastal stations',
  summary: 'Which automatic weather stations are still reporting, and what it would take to bring the rest back.',
  theme: 'clean',
  blocks: [
    { type: 'stats', items: [{ value: '42', label: 'Stations' }, { value: '31', label: 'Reporting' }, { value: '6', label: 'Need repair' }] },
    { type: 'heading', level: 2, text: 'What we found' },
    { type: 'paragraph', text: 'Most of the network still works without anyone looking after it. Northern stations fail more often, usually because of ice on the sensors.' },
    { type: 'table', headers: ['Region', 'Stations', 'Reporting'], rows: [['North', '14', '8'], ['East', '11', '10'], ['South', '17', '13']] },
    { type: 'heading', level: 2, text: 'What to do next' },
    { type: 'list', ordered: true, items: ['Heat the sensors on the six northern stations', 'Move two stations off the eroding cliff', 'Share the readings openly'] }
  ]
}

const tool = (call: object, words: string) => `${words}\n\`\`\`tool\n${JSON.stringify(call)}\n\`\`\``

test('make: a report, and a bug fixed in a project', async () => {
  show = await openShowcase()
  const { h, main, mock, url } = show
  for (const article of ARTICLES.slice(1)) await main((g, address: string) => g.scbTabs.create(address, { activate: false }), url(article.path))
  await go(h, 'sc://assistant')
  let page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  let snap = part('report')
  await box.click()
  await snap(1000)
  await typeOut(page, 'Report on our stations', snap)
  const text = `Here’s a short report.\n\n\`\`\`scterra-report\n${JSON.stringify(report)}\n\`\`\``
  mock.reply = text.match(/[\s\S]{1,34}/g)!
  mock.pace = () => snap(90)
  await box.press('Enter')
  await expect(page.getByText('Share the readings openly')).toBeVisible({ timeout: 60_000 })
  mock.pace = null
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await snap(1200)

  await go(h, 'sc://assistant/?mode=code')
  page = await h.page('sc://assistant')
  const code = page.getByRole('textbox', { name: 'Describe a change' })
  await code.click()
  snap = part('code')
  await snap(1000)
  await typeOut(page, 'Empty readings show up as zero. Can you fix that?', snap, 2)
  mock.queue.push(
    tool({ tool: 'read', path: 'src/stations.js' }, 'I’ll look at how a reading is parsed first.'),
    tool({ tool: 'edit', path: 'src/stations.js', find: '    wind: Number(wind),\n    pressure: Number(pressure)', replace: "    wind: wind === '' ? null : Number(wind),\n    pressure: pressure === '' ? null : Number(pressure)" }, 'An empty field turns into 0 there, so I’ll keep it empty instead.'),
    'Fixed. Empty readings now come through as `null` instead of `0`, so a silent station no longer looks like a calm one.'
  )
  mock.pace = async () => {
    for (let i = 0; i < 3; i++) await snap(80)
  }
  await code.press('Enter')
  await page.getByRole('button', { name: 'Close this note' }).click().catch(() => undefined)
  for (let i = 0; i < 40 && !(await page.getByText('Finished').isVisible()); i++) await snap(60)
  mock.pace = null
  await expect(page.getByText('Finished')).toBeVisible({ timeout: 20_000 })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await snap(700)
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await snap(900)
})

test('focus: a round of the timer', async () => {
  show = await openShowcase()
  const { h, main, url } = show
  for (const article of ARTICLES.slice(1)) await main((g, address: string) => g.scbTabs.create(address, { activate: false }), url(article.path))

  await go(h, 'sc://focus')
  const page = await h.page('sc://focus')
  // The page's clock is this test's to turn, so a whole round can pass in a second.
  await page.addInitScript(() => {
    const now = Date.now.bind(Date)
    const repeat = window.setInterval.bind(window)
    const w = window as unknown as { ahead: number }
    w.ahead = 0
    Date.now = () => now() + w.ahead
    window.setInterval = ((run: TimerHandler, ms?: number) => repeat(run, ms === 1000 ? 40 : ms)) as typeof window.setInterval
  })
  await invoke(page, 'study:prefs', { mode: 'countdown', focusMinutes: 25, rounds: 4 })
  await page.reload()
  await page.addStyleTag({ content: '.sc-ring__value{transition:none!important}' })
  let snap = part('focus')
  await page.mouse.move(1, 1)
  await snap(700)
  await page.getByRole('button', { name: /^Start / }).first().click()
  await page.mouse.move(1, 1)
  const ahead = (minutes: number) => page.evaluate((ms) => void ((window as unknown as { ahead: number }).ahead = ms), minutes * 60_000)
  for (let i = 0; i <= 40; i++) {
    await ahead((i / 40) * 14.55)
    await snap(110)
  }
})

/** A new tab with enough on it for each layout to show what it does. */
const newTab = (url: (path: string) => string) => ({
  widgets: [{ id: 'logo', size: 'full' }, { id: 'search', size: 'full' }, { id: 'ai', size: 'full' }, { id: 'shortcuts', size: 'full' }, { id: 'calendar', size: 'half' }, { id: 'focus', size: 'half' }, { id: 'notes', size: 'half' }],
  notes: 'Ask the harbour office about the 1936 survey',
  topSites: false,
  links: ARTICLES.map(({ title, path }) => ({ title, url: url(path) }))
})

test('search: one box, sent somewhere else, and Ctrl K', async () => {
  show = await openShowcase()
  const { h, main, url } = show
  for (const article of ARTICLES) await main((g, address: string) => g.scbTabs.create(address, { activate: false }), url(article.path))
  await go(h, 'sc://newtab')
  const page = await h.page('sc://newtab')
  await page.mouse.move(1, 1)
  let snap = part('search')
  await snap(1200)
  await page.getByRole('button', { name: /Search with something else/ }).click()
  await snap(500)
  for (const name of ['DuckDuckGo', 'YouTube', 'Wikipedia']) {
    await page.getByRole('menuitemradio', { name }).hover()
    await snap(200)
  }
  await page.getByRole('menuitemradio', { name: 'Wikipedia' }).click()
  await page.mouse.move(1, 1)
  await snap(500)
  await typeOut(page, 'lighthouses of the north coast', snap)

  await main((g) => g.scbTabs.activate(g.scbTabs.snapshot().tabs[1].id))
  await wait(900)
  snap = part('palette')
  await snap(300)
  await main((g) => g.scbActions.togglePalette())
  const overlay = await h.overlay()
  await overlay.getByRole('combobox', { name: 'Type a command' }).waitFor()
  await snap(600)
  await typeOut(overlay, 'design', snap)
  await snap(400)
})

test('design: every look put on, any colour, and all of it in each', async () => {
  test.setTimeout(420_000)
  show = await openShowcase()
  const { h, main, mock, url } = show
  for (const article of ARTICLES) await main((g, address: string) => g.scbTabs.create(address, { activate: false }), url(article.path))
  await setSetting(h, { newTab: newTab(url) })
  await go(h, 'sc://design')
  let page = await h.page('sc://design')
  let snap = part('design')
  await page.mouse.move(1, 1)
  await snap(1500)
  const looks = page.getByRole('radiogroup', { name: 'Ready-made looks' })
  for (const { name } of LOOK_PRESETS.slice(1)) {
    await looks.getByRole('radio', { name }).click()
    await page.mouse.move(1, 1)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0))
    await snap(700)
  }

  // Once round the colours, with the toolbar and tabs in them too.
  await setSetting(h, { ...DEFAULT_LOOK, accentTint: true })
  await go(h, 'sc://newtab')
  await wait(900)
  snap = part('colours')
  for (let i = 0; i < 48; i++) {
    const hue = (185 + (i * 360) / 48) % 360
    const at = (n: number) => {
      const k = (n + hue / 30) % 12
      return Math.round(255 * (0.45 - 0.33 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')
    }
    await setSetting(h, { ownAccent: `#${at(0)}${at(8)}${at(4)}` })
    await snap(130)
  }

  // Each screen in each look, light and dark.
  await setSetting(h, { ...DEFAULT_LOOK })
  await go(h, 'sc://assistant')
  page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  mock.reply = ['Here’s how the three compare.\n\n| Station | Wind | Pressure |\n|---|---|---|\n| North point | 14 kn | 1012 |\n| East reef | 22 kn | 1008 |\n| South bay | 9 kn | 1015 |\n\n**East reef is the one to watch.** Its pressure has dropped since this morning, and the wind is still rising.']
  await box.fill('Compare this morning’s readings')
  await box.press('Enter')
  await expect(page.getByText('still rising')).toBeVisible({ timeout: 30_000 })
  const chat = await main((g) => g.scbTabs.snapshot().activeId as number)
  const more = async (address: string) => {
    await main((g, to: string) => g.scbTabs.create(to), address)
    await wait(1200)
    return main((g) => g.scbTabs.snapshot().activeId as number)
  }
  const screens = { chat, tab: await more('sc://newtab'), brief: await more('sc://briefs/#i1'), focus: await more('sc://focus') }
  for (const { id, look } of LOOK_PRESETS)
    for (const theme of ['light', 'dark'] as const) {
      await setSetting(h, { ...look, theme })
      for (const [screen, tab] of Object.entries(screens)) {
        await main((g, to: number) => g.scbTabs.activate(to), tab)
        await wait(420)
        show.snap(join(OUT, 'looks', `${id}-${theme}-${screen}.png`))
      }
    }
})

test('private: the VPN, passwords and a brief', async () => {
  show = await openShowcase({ vpn: true })
  const { h, main, url } = show
  for (const article of ARTICLES.slice(1)) await main((g, address: string) => g.scbTabs.create(address, { activate: false }), url(article.path))
  await go(h, 'sc://vpn')
  let page = await h.page('sc://vpn')
  await invoke(page, 'vpn:add', VPN_LINKS, null)
  await page.reload()
  await page.mouse.move(1, 1)
  let snap = part('vpn')
  await snap(700)
  await page.getByRole('switch').first().click()
  for (let i = 0; i < 4; i++) await snap(20)
  await page.getByRole('button', { name: 'Ping', exact: true }).click()
  await page.mouse.move(1, 1)
  for (let i = 0; i < 5; i++) await snap(40)
  await snap(700)
  await page.getByRole('switch').first().click()

  await go(h, 'sc://passwords')
  page = await h.page('sc://passwords')
  await invoke(page, 'passwords:create', 'a long master password')
  for (const [address, username, password] of [['https://mail.example.com', 'sam@example.com', 'correct-horse-battery-staple'], ['https://shop.example.org', 'sam', 'marble-kettle-orbit-lantern'], ['https://bank.example.com', 'sam.field', 'velvet-tundra-spoon-eleven'], ['https://forum.example.net', 'samwise', 'copper-raven-window-drift']])
    await invoke(page, 'passwords:save', { url: address, username, password, note: '' })
  await page.reload()
  await page.mouse.move(1, 1)
  snap = part('passwords')
  await snap(900)

  await go(h, 'sc://briefs/#i1')
  page = await h.page('sc://briefs')
  await page.mouse.move(1, 1)
  snap = part('briefs')
  await snap(900)
})
