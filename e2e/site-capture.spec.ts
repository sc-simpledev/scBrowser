import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { go } from './app'
import { ARTICLES, openShowcase, VPN_LINKS, type Showcase } from './showcase'

/**
 * The website's pictures (`assets/shots`), one per scene of the landing page, as whole windows at
 * twice their size. Run by hand after the look changes, on a display with nothing else on it:
 *   Xvfb :97 -screen 0 2880x1800x24 &
 *   DISPLAY=:97 SCB_SITE_OUT=<folder> SCB_SERIF=<woff2> npx playwright test e2e/site-capture.spec.ts --workers 1
 * with TZ set so it's mid-morning there, as the pictures show the time. Then scale each to 1920x1200 and save it as WebP.
 */
test.skip(!process.env.SCB_SITE_OUT, 'Run by hand with SCB_SITE_OUT=<folder>')
const OUT = process.env.SCB_SITE_OUT ?? join(tmpdir(), 'scb-site')
if (process.env.SCB_SITE_OUT) mkdirSync(OUT, { recursive: true })

let show: Showcase
test.afterEach(async () => await show?.close())
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function shoot(name: string, page: Page = show.h.chrome) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  // The display's own pointer sits in the middle, so a row there would look picked.
  await page.mouse.move(1, 1)
  await wait(900)
  show.snap(join(OUT, `${name}.png`))
}

/** Three articles open, the first in front, and nothing else. */
async function articles() {
  const { h, main, url } = show
  for (const article of ARTICLES) await main((g, address: string) => g.scbTabs.create(address), url(article.path))
  await main((g) => {
    const { tabs } = g.scbTabs.snapshot()
    g.scbTabs.close(tabs[0].id)
    g.scbTabs.activate(tabs[1].id)
  })
  await expect(h.chrome.getByRole('tab')).toHaveCount(3)
}

/** An sc:// page in the first tab. */
async function open(address: string): Promise<Page> {
  await go(show.h, address)
  return show.h.page(address.split(/[/?#]*$|\/[?#]/)[0]!)
}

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

test('the website’s pictures', async () => {
  test.setTimeout(240_000)
  show = await openShowcase({ vpn: true })
  const { h, mock, main } = show
  await articles()
  await shoot('world')

  // Sidebar: a summary of the page, with places in it to jump to.
  await h.chrome.getByRole('button', { name: 'Assistant', exact: true }).click()
  const panel = h.chrome.getByRole('complementary', { name: 'Assistant' })
  const composer = panel.getByRole('textbox', { name: 'Message the assistant' })
  mock.queue.push(
    '**The island nobody charts** follows a day on an abandoned northern shore.\n\n- A weather station still reports every hour, to an office that has closed [1: "The old weather station still reports every hour"]\n- The keeper’s logbook ends mid-sentence in 1987 [1: "ends mid-sentence in 1987"]\n- The charts miss a reef, and a bay that is deeper than anyone wrote down [1: "a reef the survey missed"]\n\nPutting it right would take one boat and two calm days.'
  )
  await composer.fill('Summarise this page')
  await composer.press('Enter')
  await expect(panel.getByText('one boat and two calm days')).toBeVisible()
  await shoot('sidebar')
  await h.chrome.getByRole('button', { name: 'Assistant', exact: true }).click()

  // AI: a report beside the chat it came from.
  let page = await open('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  mock.queue.push(`Here’s a short report.\n\n\`\`\`scterra-report\n${JSON.stringify(report)}\n\`\`\``)
  await box.fill('Report on our stations')
  await box.press('Enter')
  await expect(page.getByText('What to do next')).toBeVisible({ timeout: 15_000 })
  await shoot('ai', page)

  // Apps: asking before it opens one, with its plan above.
  await page.getByRole('button', { name: 'New chat' }).first().click()
  mock.toolNames.push('update_plan', 'open_app')
  mock.toolQueue.push([JSON.stringify({ steps: [{ text: 'Open LibreOffice Writer', done: false }, { text: 'Write the thank-you note', done: false }, { text: 'Save it as Thanks Sam', done: false }] })])
  mock.toolQueue.push([JSON.stringify({ name: 'LibreOffice Writer' })])
  await box.fill('Write a short thank-you note to Sam in LibreOffice Writer and save it')
  await box.press('Enter')
  await expect(page.getByRole('group', { name: 'Let the assistant open and use LibreOffice Writer?' })).toBeVisible({ timeout: 15_000 })
  await shoot('apps', page)
  mock.queue.push('No problem.')
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByText('No problem.')).toBeVisible()

  // Briefs.
  page = await open('sc://briefs/#i1')
  await expect(page.getByRole('heading', { name: 'Ocean science this week' })).toBeVisible()
  await shoot('briefs', page)

  // Code: a bug found and fixed.
  page = await open('sc://assistant/?mode=code')
  const code = page.getByRole('textbox', { name: 'Describe a change' })
  mock.queue.push(
    tool({ tool: 'read', path: 'src/stations.js' }, 'I’ll look at how a reading is parsed first.'),
    tool({ tool: 'edit', path: 'src/stations.js', find: '    wind: Number(wind),\n    pressure: Number(pressure)', replace: "    wind: wind === '' ? null : Number(wind),\n    pressure: pressure === '' ? null : Number(pressure)" }, 'An empty field turns into 0 there, so I’ll keep it empty instead.'),
    'Fixed. Empty readings now come through as `null` instead of `0`, so a silent station no longer looks like a calm one.\n\nThe change is in `src/stations.js`.'
  )
  await code.fill('Empty readings are showing up as zero. Can you fix that?')
  await code.press('Enter')
  await expect(page.getByText('no longer looks like a calm one')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Close this note' }).click()
  await shoot('code', page)

  // VPN and passwords.
  page = await open('sc://vpn')
  await page.evaluate((links) => (window as unknown as { scbInternal: { invoke(channel: string, ...args: unknown[]): Promise<unknown> } }).scbInternal.invoke('vpn:add', links, null), VPN_LINKS)
  await page.reload()
  await page.getByRole('switch').first().click()
  await page.getByRole('button', { name: 'Ping', exact: true }).click()
  await expect(page.getByText('268 ms').or(page.getByText(/2[67]\d ms/))).toBeVisible()
  await shoot('vpn', page)
  await page.getByRole('switch').first().click()

  page = await open('sc://passwords')
  await page.evaluate(async () => {
    const bridge = (window as unknown as { scbInternal: { invoke(channel: string, ...args: unknown[]): Promise<unknown> } }).scbInternal
    await bridge.invoke('passwords:create', 'a long master password')
    for (const [url, username, password] of [['https://mail.example.com', 'sam@example.com', 'correct-horse-battery-staple'], ['https://shop.example.org', 'sam', 'marble-kettle-orbit-lantern'], ['https://bank.example.com', 'sam.field', 'velvet-tundra-spoon-eleven'], ['https://forum.example.net', 'samwise', 'copper-raven-window-drift']])
      await bridge.invoke('passwords:save', { url, username, password, note: '' })
  })
  await page.reload()
  await shoot('vault', page)
  expect(await main((g) => g.scbTabs.snapshot().tabs.length)).toBe(3)
})
