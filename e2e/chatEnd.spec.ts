import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { LOOK_PRESETS } from '../packages/shared/src/design'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, setSetting, type Harness } from './app'

/** A conversation, wherever there is one, keeps its newest message in sight (shared/followEnd.ts), and shows what's open beside it. */
let h: Harness
let mock: AiMock
let folder = ''

test.beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'scb-end-'))
  writeFileSync(join(folder, 'a.txt'), 'one\n')
  h = await launch()
  mock = await startAiMock()
  await go(h, 'sc://ai')
  const ai = await h.page('sc://ai')
  await ai.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await ai.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await ai.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await ai.getByRole('combobox', { name: 'API format' }).selectOption('openai')
  await ai.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
  await ai.getByRole('button', { name: 'Add provider' }).click()
  await expect(ai.getByText('Connected, 1 model available')).toBeVisible()
  await ai.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption('mock-model')
})
test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock.server.closeAllConnections()
  mock.server.close()
  rmSync(folder, { recursive: true, force: true })
})

const size = (width: number, height = 800) => h.app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]!.setSize(to[0]!, to[1]!), [width, height])
const LONG = Array.from({ length: 60 }, (_, at) => `Line ${at} of a long answer.`).join('\n\n')
const REPORT = JSON.stringify({ title: 'Harbours', summary: 'What closed.', blocks: [{ type: 'table', headers: ['Harbour', 'Notes'], rows: [['Northsea', `https://example.com/${'averylongaddress'.repeat(9)}`]] }] })
/** How far what's newest is below what shows of the conversation. */
const below = (log: Locator) => log.evaluate((one) => Math.round(one.scrollHeight - one.scrollTop - one.clientHeight))

/** The same conversation in either place: a long answer in one piece, reading back up, another message, and a step to allow. */
async function followed(place: Page | Locator, allow: () => Locator) {
  const box = place.getByRole('textbox', { name: 'Message the assistant' })
  const log = place.getByRole('log', { name: 'Conversation' })
  const say = async (text: string) => {
    await box.fill(text)
    await box.press('Enter')
  }
  mock.queue.push(LONG)
  await say('Tell me at length')
  await expect(log.getByText('Line 59 of a long answer.')).toBeVisible()
  await expect.poll(() => below(log)).toBeLessThan(2)
  await expect(log.getByText('Line 59 of a long answer.')).toBeInViewport()
  // Reading back up, what comes next leaves the place alone, but a message of one's own goes to the end.
  await log.evaluate((one) => one.scrollTo(0, 0))
  mock.queue.push(LONG)
  await say('And again')
  await expect(log.getByText('Line 59 of a long answer.')).toHaveCount(2)
  await expect.poll(() => below(log)).toBeLessThan(2)
  mock.toolNames.push('open_tab')
  mock.toolQueue.push([JSON.stringify({ url: 'https://one.example/' })])
  mock.queue.push('Opened it.')
  await say('Open a page')
  await expect(allow()).toBeInViewport({ ratio: 1 })
  await expect.poll(() => below(log)).toBeLessThan(2)
  await expect(log.getByText('Open a page', { exact: true })).toBeInViewport()
}

test('the assistant’s page keeps the newest message in sight, and reading back up is left alone', async () => {
  await setSetting(h, { assistantPermission: 'ask', saveChats: true })
  await go(h, 'sc://assistant/')
  const page = await h.page('sc://assistant')
  await followed(page, () => page.getByRole('button', { name: 'Allow' }))
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByText('Opened it.')).toBeVisible()
  // Arriving while the person reads further up.
  const log = page.getByRole('log', { name: 'Conversation' })
  let letGo = () => {}
  mock.hold = new Promise((done) => (letGo = done))
  mock.queue.push(LONG)
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Once more')
  await box.press('Enter')
  await log.evaluate((one) => one.scrollTo(0, 40))
  letGo()
  await expect(log.getByText('Line 59 of a long answer.')).toHaveCount(3)
  expect(await log.evaluate((one) => one.scrollTop)).toBe(40)
  // The chat's name is the page's heading.
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tell me at length')
})

test('so does the side panel, where the step to allow takes room from the conversation', async () => {
  await setSetting(h, { assistantPermission: 'ask' })
  await go(h, 'sc://history')
  await h.chrome.getByRole('button', { name: 'Assistant', exact: true }).click()
  const panel = h.chrome.getByRole('complementary', { name: 'Assistant' })
  await followed(panel, () => panel.getByRole('button', { name: 'Allow' }))
})

test('and Terra Code, whose session panel closes with Esc where it lies over the session', async () => {
  await size(1300)
  await setSetting(h, { coderFolder: folder, coderMode: 'edits', saveChats: true, coderNotify: false })
  await go(h, 'sc://assistant/?mode=code')
  const page = await h.page('sc://assistant')
  const tool = (call: object) => `Working.\n\`\`\`tool\n${JSON.stringify(call)}\n\`\`\``
  const items = ['One', 'Two', 'Three', 'Four'].map((text) => ({ text, status: 'pending' }))
  mock.queue.push(LONG)
  const box = page.getByRole('textbox', { name: 'Describe a change' })
  await box.fill('Tell me at length')
  await box.press('Enter')
  const log = page.getByRole('log', { name: 'Terra Code' })
  await expect(log.getByText('Line 59 of a long answer.')).toBeVisible()
  await expect.poll(() => below(log)).toBeLessThan(2)
  // The checklist and the file changed open a panel over the box.
  mock.queue.push(tool({ tool: 'todo', items }), tool({ tool: 'write', path: 'a.txt', content: 'two\n' }), `${LONG}\n\n${tool({ tool: 'run', command: 'echo hello' })}`)
  await box.fill('Run a command')
  await box.press('Enter')
  await expect(log.getByRole('button', { name: 'Decline' })).toBeInViewport({ ratio: 1 })
  await log.getByRole('button', { name: 'Decline' }).click()

  await size(620)
  await page.getByRole('button', { name: 'Show the session panel' }).click()
  await expect(page.getByRole('complementary', { name: 'Session' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('complementary', { name: 'Session' })).toHaveCount(0)
})

test('what’s open beside the chat is marked in every look, a wide table scrolls by itself, and a narrow window holds the list of chats', async () => {
  await size(1300)
  await setSetting(h, { saveChats: true })
  await go(h, 'sc://assistant/')
  const page = await h.page('sc://assistant')
  mock.queue.push(`Two.\n\n\`\`\`scterra-file name="notes.md"\n# Notes\n\`\`\`\n\nAnd:\n\n\`\`\`scterra-report\n${REPORT}\n\`\`\``)
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Make both')
  await box.press('Enter')
  const cards = page.getByRole('log').locator('button.sc-card')
  await expect(cards).toHaveCount(2)
  const report = cards.filter({ hasText: 'Harbours' })
  if ((await report.getAttribute('aria-pressed')) !== 'true') await report.click()
  await expect(report).toHaveAttribute('aria-pressed', 'true')
  for (const { id, look } of LOOK_PRESETS) {
    await setSetting(h, look)
    await page.waitForTimeout(100)
    const fills = await cards.evaluateAll((all) => all.map((card) => getComputedStyle(card).background))
    expect.soft(new Set(fills).size, id).toBe(2)
  }
  const pane = page.getByRole('region', { name: 'Report' })
  const [sideways, table] = await pane.evaluate((one) => {
    const scrolls = [...one.querySelectorAll<HTMLElement>('*')].filter((each) => /auto|scroll/.test(getComputedStyle(each).overflowX) && each.scrollWidth > each.clientWidth + 1)
    return [scrolls.filter((each) => !each.matches('.table')).length, scrolls.filter((each) => each.matches('.table')).length]
  })
  expect([sideways, table]).toEqual([0, 1])
  await pane.getByRole('button', { name: 'Close report' }).click()

  await setSetting(h, LOOK_PRESETS[0]!.look)
  await size(520, 700)
  await page.getByRole('button', { name: 'Show chats' }).click()
  await expect(page.getByRole('navigation', { name: 'Saved chats' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
