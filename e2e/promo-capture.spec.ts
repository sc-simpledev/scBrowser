import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { ACCENTS } from '../packages/shared/src/privacy'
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

test('focus: a round of the timer, then every theme', async () => {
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

  // The same moment in dark, and in each accent. The toolbar's own count is moved on to match.
  await h.chrome.evaluate((ms) => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + ms
  }, 14.55 * 60_000)
  await wait(1100)
  snap = part('themes')
  for (const { id: accent } of ACCENTS) {
    await setSetting(h, { accent })
    // An open page takes a new accent when it's next loaded.
    await page.reload()
    await page.addStyleTag({ content: '.sc-ring__value{transition:none!important}' })
    await ahead(14.55)
    for (const theme of ['light', 'dark'] as const) {
      await setSetting(h, { theme })
      await page.mouse.move(1, 1)
      await snap(600)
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
