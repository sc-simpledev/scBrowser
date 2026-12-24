import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, serveSite, titled, type Harness, type Site } from './app'

/** 1.2.2's bug hunt through the assistant: one chat open in two places, and Retry stopped early. */
let h: Harness
let site: Site
let mock: AiMock

test.beforeEach(async () => {
  mock = await startAiMock()
  site = await serveSite({ '/article': titled('Long read', '<p>The secret ingredient is cardamom.</p>') })
  h = await launch()
  await go(h, 'sc://ai')
  const page = await h.page('sc://ai')
  await page.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await page.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await page.getByRole('button', { name: 'Add provider' }).click()
  const picker = page.getByRole('combobox', { name: 'Chat model for Mock AI' })
  await expect(page.getByText('Connected, 1 model available')).toBeVisible()
  await picker.selectOption('mock-model')
  await expect(picker).toHaveValue('mock-model')
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock.server.closeAllConnections()
  mock.server.close()
  site.server.close()
})

const panel = () => h.chrome.getByRole('complementary', { name: 'Assistant' })

async function ask(where: Page | ReturnType<typeof panel>, text: string, reply: string) {
  mock.queue = [reply]
  const box = where.getByRole('textbox', { name: 'Message the assistant' })
  await box.click()
  await box.fill(text)
  await box.press('Enter')
  await expect(where.getByText(reply)).toBeVisible()
}

/** Pressing a page after another gives its window the keyboard back. Playwright tells every page it always has it, so none hears that here. */
const comeBackTo = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))

const asked = () => (mock.requests.at(-1)?.body.messages ?? []).filter((message) => message.role === 'user').map((message) => (typeof message.content === 'string' ? message.content : ''))

test('a chat carried on in a tab and then in the side panel keeps what was said in both', async () => {
  await go(h, site.url('/article'))
  await expect(activeTab(h)).toHaveText('Long read')
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await ask(panel(), 'One?', 'Answer one.')
  await panel().getByRole('button', { name: 'Open in a tab' }).click()
  const page = await h.page('sc://assistant')
  await expect(page.getByText('Answer one.')).toBeVisible()
  await ask(page, 'Two?', 'Answer two.')

  // Back in the panel, which showed only the first question.
  await comeBackTo(h.chrome)
  await expect(panel().getByText('Answer two.')).toBeVisible()
  await ask(panel(), 'Three?', 'Answer three.')
  expect(asked().join('\n')).toContain('Two?')

  // And in the tab again.
  await h.chrome.getByRole('tab', { name: 'Long read' }).click()
  await h.chrome.getByRole('tab', { name: 'Assistant' }).click()
  await comeBackTo(page)
  await expect(page.getByText('Answer three.')).toBeVisible()
  await ask(page, 'Four?', 'Answer four.')
  await page.reload()
  for (const said of ['One?', 'Answer one.', 'Two?', 'Answer two.', 'Three?', 'Answer three.', 'Four?', 'Answer four.']) await expect(page.getByRole('log', { name: 'Conversation' }).getByText(said, { exact: true })).toBeVisible()
  // The panel still says which page the first answer read.
  await h.chrome.getByRole('tab', { name: 'Long read' }).click()
  await expect(panel().getByText('Answer four.')).toBeVisible()
  await expect(panel().getByText('Read Long read').first()).toBeVisible()
})

test('Retry stopped before a word came keeps the reply it would have replaced', async () => {
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  await ask(page, 'One?', 'Answer one.')
  await expect.poll(() => page.url()).toContain('sc://assistant')
  let release = () => undefined as void
  mock.hold = new Promise((done) => (release = done))
  await page.getByText('Answer one.').hover()
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  mock.hold = null
  release()
  // Opened again, it's as it was.
  const id = await h.chrome.evaluate(async () => (await window.scb.invoke('chats:list'))[0]!.id)
  await go(h, `sc://assistant/?chat=${id}`)
  await expect(page.getByRole('log', { name: 'Conversation' }).getByText('Answer one.')).toBeVisible()
})
