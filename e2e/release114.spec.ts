import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, serveSite, setSetting, titled, type Harness, type Site } from './app'

let h: Harness
let mock: AiMock | null = null
let site: Site

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>

test.beforeEach(async () => {
  site = await serveSite({ '/tides': titled('Reading the tides', '<p>Tides rise and fall twice a day.</p>') })
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.close()
  if (mock) {
    mock.server.closeAllConnections()
    mock.server.close()
    mock = null
  }
})

async function addProvider() {
  mock = await startAiMock()
  await go(h, 'sc://ai')
  const page = await h.page('sc://ai')
  await page.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await page.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await page.getByRole('combobox', { name: 'API format' }).selectOption('openai')
  await page.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
  await page.getByRole('button', { name: 'Add provider' }).click()
  await expect(page.getByText('Connected, 1 model available')).toBeVisible()
  await page.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption('mock-model')
}

const panel = () => h.chrome.getByRole('complementary', { name: 'Assistant' })
const composer = () => panel().getByRole('textbox', { name: 'Message the assistant' })

async function openOnTides() {
  await go(h, site.url('/tides'))
  await expect(activeTab(h)).toHaveText('Reading the tides')
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await expect(composer()).toBeVisible()
}

const LONG = Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of what I pasted`).join('\n')

test('the side panel: its chips fit, a thinking level and its reasoning, a temporary chat, long messages fold, and Esc stops a reply', async () => {
  h = await launch()
  await addProvider()
  await setSetting(h, { assistantEffort: 'high' })
  await openOnTides()

  // At the panel's usual width "This page" reads in full; Web keeps its globe and its name for screen readers.
  const pageChip = panel().getByRole('button', { name: /^Reading the tides: page text/ })
  await expect(pageChip).toHaveText('This page')
  expect(await pageChip.locator('span').evaluate((span) => span.scrollWidth <= span.clientWidth)).toBe(true)
  await expect(panel().getByRole('button', { name: 'Web', exact: true })).toBeVisible()

  // The thinking level is the assistant page's, picked here from the reply style button's menu.
  await expect(panel().getByRole('button', { name: 'Reply style: Normal. Thinking: High' })).toBeVisible()

  // A temporary chat is chosen before the first message, and said at the top while it lasts.
  await panel().getByRole('button', { name: 'Temporary chat: not saved, memory off' }).click()
  await expect(panel().getByText('Temporary chat: not saved to your chats, and memory isn’t used or added to.')).toBeVisible()
  await expect(panel().locator('header').getByText('Temporary', { exact: true })).toBeVisible()

  mock!.thinking.push('Weighing the tides first.')
  mock!.queue.push('Twice a day.')
  await composer().fill(LONG)
  await composer().press('Enter')
  await expect(panel().getByText('Twice a day.')).toBeVisible()
  const asked = mock!.requests.at(-1)!.body
  expect(JSON.stringify(asked.messages)).toContain('Line 30 of what I pasted')

  // The reasoning sits folded above the reply.
  await expect(panel().getByRole('region', { name: 'Reasoning' })).toContainText('Weighing the tides first.')
  // The long message folds, opens and folds again; it can be copied.
  const more = panel().getByRole('button', { name: 'Show more' })
  await expect(more).toBeVisible()
  await more.click()
  await expect(panel().getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
  await panel().getByRole('button', { name: 'Show less' }).click()
  await expect(panel().getByRole('button', { name: 'Copy message' })).toHaveCount(1)
  // Past its first message the chat can't change its mind, and nothing was kept.
  await expect(panel().getByRole('button', { name: /^Temporary chat: not saved/ })).toHaveCount(0)
  expect(await main((g) => g.scbCore.services.chats.list().length as number)).toBe(0)

  // A long reply scrolls the start out of sight: a button brings the newest message back.
  mock!.queue.push(Array.from({ length: 60 }, (_, index) => `Point ${index + 1}.`).join('\n\n'))
  await composer().fill('Tell me more')
  await composer().press('Enter')
  await expect(panel().getByText('Point 60.')).toBeVisible()
  const log = panel().getByRole('log', { name: 'Conversation' })
  await log.evaluate((box) => (box.scrollTop = 0))
  const newest = panel().getByRole('button', { name: 'Go to the newest message' })
  await expect(newest).toBeVisible()
  await newest.click()
  await expect(newest).toHaveCount(0)

  // Esc in the box stops a reply that's still coming.
  mock!.hang = true
  await composer().fill('Keep going')
  await composer().press('Enter')
  await expect(panel().getByRole('button', { name: 'Stop' })).toBeVisible()
  await composer().press('Escape')
  await expect(panel().getByRole('button', { name: 'Send' })).toBeVisible()
  expect(await main((g) => g.scbCore.services.chats.list().length as number)).toBe(0)

  // A new chat is an ordinary one again.
  mock!.hang = false
  await panel().getByRole('button', { name: 'New chat' }).click()
  await expect(panel().locator('header').getByText('Temporary', { exact: true })).toHaveCount(0)
  await expect(panel().getByRole('button', { name: 'Temporary chat: not saved, memory off' })).toHaveAttribute('aria-pressed', 'false')
})

test('carried on in the side panel, a chat keeps its reasoning and folder changes, and its export lists them', async () => {
  h = await launch()
  await addProvider()
  await main(
    (g, folder) =>
      g.scbCore.services.chats.save('chat-notes', [
        { role: 'user', content: 'Tidy my notes' },
        { role: 'assistant', content: 'Done, I made a summary.', thinking: 'Reading the notes first.', outputs: { folder: { name: 'Notes', path: folder }, undoId: 'undo-1', files: [{ path: 'summary.md', kind: 'created' }] } }
      ]),
    mkdtempSync(join(tmpdir(), 'scb-notes-'))
  )
  await openOnTides()
  await panel().getByRole('button', { name: 'Saved chats' }).click()
  await panel().getByRole('button', { name: /Tidy my notes/ }).first().click()
  await expect(panel().getByText('Done, I made a summary.')).toBeVisible()
  await expect(panel().getByRole('region', { name: 'Reasoning' })).toContainText('Reading the notes first.')

  mock!.queue.push('Anything else?')
  await composer().fill('Thanks')
  await composer().press('Enter')
  await expect(panel().getByText('Anything else?')).toBeVisible()
  await expect
    .poll(() => main((g) => JSON.stringify(g.scbCore.services.chats.get('chat-notes').turns[1])))
    .toContain('"outputs":{"folder":{"name":"Notes"')
  const kept = await main((g) => g.scbCore.services.chats.get('chat-notes').turns[1] as { thinking?: string; outputs?: { files: { path: string }[] } })
  expect(kept.thinking).toBe('Reading the notes first.')
  expect(kept.outputs?.files[0]?.path).toBe('summary.md')

  const folder = mkdtempSync(join(tmpdir(), 'scb-export-'))
  const file = join(folder, 'chat.md')
  await h.app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
  }, file)
  await panel().getByRole('button', { name: 'Save chat as Markdown' }).click()
  await expect.poll(() => existsSync(file)).toBe(true)
  expect(readFileSync(file, 'utf8')).toContain('_In the folder Notes:_\n\n- Made `summary.md`')
})

test('the assistant page keeps a draft for each chat, folds long messages, and Esc stops a reply', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  let page = await h.page('sc://assistant')
  let box = page.getByRole('textbox', { name: 'Message the assistant' })
  mock!.queue.push('Noted.')
  await box.fill(LONG)
  await box.press('Enter')
  await expect(page.getByText('Noted.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show more' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy message' })).toHaveCount(1)
  const chat = await main((g) => g.scbCore.services.chats.list()[0].id as string)

  // Typed and not sent, then off to a new chat and back: it's still there.
  await box.fill('Half a thought')
  await go(h, 'sc://assistant/')
  page = await h.page('sc://assistant/')
  box = page.getByRole('textbox', { name: 'Message the assistant' })
  await expect(box).toHaveValue('')
  await box.fill('A new idea')
  await go(h, `sc://assistant/?chat=${chat}`)
  page = await h.page(`sc://assistant/?chat=${chat}`)
  box = page.getByRole('textbox', { name: 'Message the assistant' })
  await expect(box).toHaveValue('Half a thought')
  await go(h, 'sc://assistant/')
  page = await h.page('sc://assistant/')
  box = page.getByRole('textbox', { name: 'Message the assistant' })
  await expect(box).toHaveValue('A new idea')

  // Sent, the new chat's draft is gone, and Esc stops a reply that's still coming.
  mock!.hang = true
  await box.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await box.press('Escape')
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('scb-draft:new'))).toBeNull()
})
