import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

test('a chat started from a project’s page takes nothing along from the chat before it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ai122-'))
  await h.app.evaluate(({ dialog }, path) => (dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never), folder)
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  await page.getByRole('button', { name: 'Add to the message' }).click()
  await page.getByRole('menuitem', { name: /^Folder/ }).click()
  await expect(page.getByRole('button', { name: /^Stop working in ai122-/ })).toBeVisible()
  await page.locator('input[aria-label="Photos to send"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') })
  await expect(page.getByRole('button', { name: /Remove photo/ })).toBeVisible()

  await page.getByRole('navigation', { name: 'Assistant' }).getByRole('button', { name: 'Projects' }).click()
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('form', { name: 'New project' }).getByRole('textbox', { name: 'Project name' }).fill('Kitchen')
  await page.getByRole('button', { name: 'Create project' }).click()
  const box = page.getByRole('textbox', { name: 'Start a chat in Kitchen' })
  await box.fill('How long is the bench?')
  await box.press('Enter')
  await expect(page.getByText('Hello there')).toBeVisible()
  const sent = JSON.stringify(mock.requests.at(-1)!.body.messages)
  expect(sent).toContain('How long is the bench?')
  expect(sent).not.toContain('image_url')
  expect(sent).not.toContain('ai122-')
  await expect(page.getByRole('button', { name: /^Stop working in/ })).toHaveCount(0)
})

test('a report can be edited again after words with Markdown’s marks were typed into it', async () => {
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  mock.queue = ['Here.\n\n```scterra-report\n{"title":"Plan","summary":"","theme":"clean","blocks":[{"type":"paragraph","text":"First words"},{"type":"paragraph","text":"Second words"}]}\n```']
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Plan it')
  await box.press('Enter')
  const report = page.getByRole('region', { name: 'Report' })
  await report.getByRole('button', { name: /^Edit/ }).click()
  const change = async (from: string, to: string) => {
    await report.getByText(from, { exact: true }).fill(to)
    await report.getByText(to, { exact: true }).blur()
  }
  await change('First words', 'Run `npm test` **now**')
  await change('Second words', 'Changed too')
  const id = await h.chrome.evaluate(async () => (await window.scb.invoke('chats:list'))[0]!.id)
  await go(h, `sc://assistant/?chat=${id}`)
  const again = page.getByRole('region', { name: 'Report' })
  await expect(again.getByText('Run npm test now')).toBeVisible()
  await expect(again.getByText('Changed too')).toBeVisible()
})

test('a note that doesn’t fit in memory stays in the box in AI setup, and says why', async () => {
  await h.chrome.evaluate(async () => {
    for (let n = 0; n < 100; n++) await window.scb.invoke('memory:add', `Note ${n}`)
  })
  // Left and come back to, so the page lists them.
  await go(h, site.url('/article'))
  await expect(activeTab(h)).toHaveText('Long read')
  await go(h, 'sc://ai')
  const page = await h.page('sc://ai')
  const box = page.getByRole('textbox', { name: 'New note' })
  await box.fill('One more')
  await box.press('Enter')
  await expect(page.getByText('Your notes are full')).toBeVisible()
  await expect(box).toHaveValue('One more')
  await page.getByRole('button', { name: 'Remove note' }).first().click()
  await box.press('Enter')
  await expect(box).toHaveValue('')
  await expect(page.getByRole('textbox', { name: 'Note', exact: true }).first()).toHaveValue('One more')
})

test('the address of a deleted project says so, with a way back to the others', async () => {
  await go(h, 'sc://assistant/?project=long-gone')
  const page = await h.page('sc://assistant')
  await expect(page.getByText('This project isn’t here any more')).toBeVisible()
  await page.getByRole('button', { name: 'All projects' }).click()
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible()
})

test('words typed in the side panel stay when a starter begins the chat', async () => {
  await go(h, site.url('/article'))
  await expect(activeTab(h)).toHaveText('Long read')
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  const box = panel().getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('And is it any good?')
  mock.queue = ['A spice.']
  await panel().getByRole('button', { name: 'Explain it simply' }).click()
  await expect(panel().getByText('A spice.')).toBeVisible()
  await expect(box).toHaveValue('And is it any good?')
  // Another chat still has its own.
  await panel().getByRole('button', { name: 'New chat' }).click()
  await expect(box).toHaveValue('')
})

test('a search that opens a chat marks the word in Turkish too', async () => {
  await go(h, site.url('/article'))
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await ask(panel(), 'Nasıl?', 'İstanbul İzmir güzel')
  await expect.poll(async () => (await h.chrome.evaluate(() => window.scb.invoke('chats:list'))).length).toBe(1)
  const id = (await h.chrome.evaluate(() => window.scb.invoke('chats:list')))[0]!.id
  await go(h, `sc://assistant/?chat=${encodeURIComponent(id)}&find=${encodeURIComponent('güzel')}`)
  const page = await h.page('sc://assistant')
  await expect(page.getByText('İstanbul İzmir güzel')).toBeVisible()
  await expect.poll(() => page.evaluate(() => [...((CSS.highlights.get('sc-found') as unknown as Iterable<Range>) ?? [])].map(String)), { timeout: 3500 }).toEqual(['güzel'])
})
