import { expect, test, type Page } from '@playwright/test'
import { go, launch, setSetting, type Harness } from './app'

/** Briefs in the four looks they have at sc://design: their list, a brief read, and what goes on paper. */
let h: Harness
const TEXT = `The tide came in early, and three harbours closed before lunch. Boats that had left at dawn waited outside until the evening.

## In numbers

| Harbour | Boats | Closed at | Opened again | Notes on what happened there |
|---|---:|---|---|---|
| Northsea | 12 | 09:30 | 18:00 | The longest of the three |
| East | 140 | 11:45 | 19:20 | Two ferries turned back, see https://example.com/a/very/long/address/that/has/no/spaces/in/it/at/all |

After the table, a paragraph long enough to go onto a second line, and then onto a third in a narrow window.

\`\`\`
${'const tide = 1; '.repeat(20)}
\`\`\`
`
test.beforeEach(async () => {
  h = await launch()
  await h.app.evaluate((_electron, text) => {
    const now = Date.now()
    const kv = (globalThis as unknown as { scbCore: { briefs: { deps: { kv: { set(key: string, value: unknown): void } } } } }).scbCore.briefs.deps.kv
    const issue = (id: string, title: string, at: number, more: object = {}) => ({ id, scheduleId: 's1', title, topic: 't', length: 'short', createdAt: now - at, text, sources: [], unseen: false, ...more })
    kv.set('briefs:issues', [
      issue('i1', 'Harbours this week', 1000, { unseen: true }),
      issue('i2', 'A title long enough that it has to go onto a second line wherever it is shown in a list of briefs', 2000, { unseen: true }),
      issue('i3', 'No headings', 3000, { text: 'One paragraph of words that goes on for a while. '.repeat(12) + '\n\n' + 'And another one of them. '.repeat(20) })
    ])
    kv.set('briefs:schedules', [{ id: 's1', title: 'Harbours', topic: 't', time: '08:00', frequency: 'daily', weekday: 1, length: 'short', paused: false, createdAt: now, nextRunAt: now + 3600_000, lastRunAt: now, error: null }])
  }, TEXT)
})
test.afterEach(async () => {
  await h.close().catch(() => undefined)
})

const size = (width: number) => h.app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]!.setSize(to, 900), width)
async function list(): Promise<Page> {
  await go(h, 'sc://newtab/')
  await go(h, 'sc://briefs/')
  const page = await h.page('sc://briefs')
  // A new one opens by itself.
  const back = page.getByRole('button', { name: 'All briefs' })
  await back.or(page.getByRole('heading', { name: 'Briefs', level: 1 })).first().waitFor()
  if (await back.isVisible()) await back.click()
  await page.getByRole('button', { name: /Harbours this week/ }).waitFor()
  return page
}
async function read(page: Page, title = 'Harbours this week') {
  await page.getByRole('button', { name: new RegExp(title) }).click()
  await expect(page.getByRole('article', { name: title })).toBeVisible()
}
/** Words of a table that go onto a second line by themselves. None that long is broken for want of room. */
const broken = (page: Page) =>
  page.locator('.sc-brief-reader table').evaluate((table) => {
    const found: string[] = []
    const words = document.createTreeWalker(table, NodeFilter.SHOW_TEXT)
    for (let node = words.nextNode(); node; node = words.nextNode())
      for (const { 0: word, index } of (node.textContent ?? '').matchAll(/\S+/g)) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + word.length)
        if (word.length < 20 && new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) found.push(word)
      }
    return found
  })

test('no word of a table is broken in two, on screen or on paper, and code on paper is all there', async () => {
  await size(620)
  const page = await list()
  await read(page)
  for (const briefLook of ['report', 'newspaper', 'cards', 'notebook']) {
    await setSetting(h, { briefLook })
    if (briefLook !== 'report') await expect(page.locator('html')).toHaveAttribute('data-brief', briefLook)
    expect.soft([briefLook, await broken(page)]).toEqual([briefLook, []])
  }
  await setSetting(h, { briefLook: 'report' })
  await size(900)
  await page.emulateMedia({ media: 'print' })
  expect(await broken(page)).toEqual([])
  const past = await page.locator('.sc-brief-reader pre').evaluate((code) => [code.scrollWidth - code.clientWidth, getComputedStyle(code).overflowX])
  expect(past).toEqual([0, 'visible'])
})

test('Newspaper sets a table across both columns, and a brief with no headings in columns too', async () => {
  await size(1300)
  await setSetting(h, { briefLook: 'newspaper' })
  const page = await list()
  await read(page)
  const [table, part] = await page.locator('.sc-brief-reader .sc-table').evaluate((one) => [one.getBoundingClientRect().width, one.closest('.sc-prose')!.getBoundingClientRect().width])
  expect(table!).toBeGreaterThan(part! * 0.9)
  await list()
  await read(page, 'No headings')
  await expect(page.locator('.sc-brief-part .sc-prose')).toHaveCSS('column-count', '2')
})

test('Notebook rules every paragraph at its own lines, so words after a table are still on them', async () => {
  await setSetting(h, { briefLook: 'notebook' })
  const page = await list()
  await read(page)
  const paragraphs = page.locator('.sc-brief-reader .sc-prose > p')
  await expect(paragraphs).toHaveCount(2)
  for (const paragraph of await paragraphs.all()) await expect(paragraph).toHaveCSS('background-image', /gradient/)
})

test('in the list, titles share one face, new or read, and are shown whole in Cards and Newspaper', async () => {
  for (const briefLook of ['newspaper', 'cards']) {
    await setSetting(h, { briefLook })
    const page = await list()
    await expect(page.locator('html')).toHaveAttribute('data-brief', briefLook)
    const titles = await page.locator('.sc-brief-title').evaluateAll((words) => words.map((one) => ({ face: getComputedStyle(one).fontFamily, cut: one.scrollWidth > one.clientWidth })))
    expect(new Set(titles.map(({ face }) => face)).size).toBe(1)
    expect(titles.map(({ cut }) => cut)).toEqual([false, false, false])
  }
})

test('a brief closed from the keyboard gives back the place in the list', async () => {
  const page = await list()
  const row = page.getByRole('button', { name: /No headings/ })
  await row.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: 'No headings' })).toBeVisible()
  await page.getByRole('button', { name: 'All briefs' }).focus()
  await page.keyboard.press('Enter')
  await expect(row).toBeFocused()
})

test('a brief just opened leaves the keyboard where the person has put it since', async () => {
  const page = await list()
  // Frames come when they're asked for, as on a slow computer.
  await page.evaluate(() => {
    const waiting: FrameRequestCallback[] = []
    window.requestAnimationFrame = (run) => waiting.push(run)
    Object.assign(window, { draw: () => waiting.splice(0).forEach((run) => run(performance.now())) })
  })
  const draw = () => page.evaluate(() => new Promise((done) => ((window as unknown as { draw: () => void }).draw(), setTimeout(done, 50))))
  await page.getByRole('button', { name: /No headings/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: 'No headings' })).toBeVisible()
  await draw()
  const back = page.getByRole('button', { name: 'All briefs' })
  await back.focus()
  await draw()
  await expect(back).toBeFocused()
})
