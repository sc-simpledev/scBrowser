import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, type Harness } from './app'

let h: Harness
let mock: AiMock | null = null
let base: string

test.beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'scb-cowork-'))
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  rmSync(base, { recursive: true, force: true })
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

/** The folder dialog, answered with this folder, as the person picking it would. */
const answerFolderDialog = (path: string) =>
  h.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [picked] })) as typeof dialog.showOpenDialog
  }, path)

test('a folder handed to the chat: files made there are listed under the reply, open, and Undo puts the folder back', async () => {
  const work = join(base, 'Receipts')
  mkdirSync(work)
  writeFileSync(join(work, 'march.txt'), 'Coles 20.50')
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')

  await answerFolderDialog(work)
  await page.getByRole('button', { name: 'Add to the message' }).click()
  await page.getByRole('menuitem', { name: /^Folder/ }).click()
  const chip = page.getByRole('button', { name: 'Receipts', exact: true })
  await expect(chip).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop working in Receipts' })).toBeVisible()

  // The model reads a receipt, then makes a spreadsheet, which asks first in the safest mode.
  mock!.toolNames.push('read_file', 'write_file')
  mock!.toolQueue.push([JSON.stringify({ path: 'march.txt' })])
  mock!.toolQueue.push([JSON.stringify({ path: 'Expenses.xlsx', content: 'Shop,Amount\nColes,20.50' })])
  mock!.queue.push('I made Expenses.xlsx.')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Make my expenses sheet')
  await box.press('Enter')
  await expect(page.getByText(/Make .Expenses\.xlsx. in Receipts\?/)).toBeVisible()
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page.getByText('I made Expenses.xlsx.')).toBeVisible()
  expect(existsSync(join(work, 'Expenses.xlsx'))).toBe(true)
  // The tools went with the request, and the model was told where it works.
  const offered = mock!.requests[0]!.body.tools!.map((tool) => tool.function?.name)
  expect(offered).toEqual(expect.arrayContaining(['list_files', 'read_file', 'write_file', 'delete_file']))
  expect(JSON.stringify(mock!.requests[0]!.body.messages)).toContain(work)
  // What the receipt said reached the model as the file's text, marked as data.
  expect(JSON.stringify(mock!.requests[1]!.body.messages)).toContain('Coles 20.50')

  const card = page.getByRole('region', { name: 'Changes in Receipts' })
  await expect(card).toContainText('Expenses.xlsx')
  await expect(card).toContainText('Made')
  // Kept with the chat, for Undo later.
  const savedOutputs = () =>
    h.app.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = globalThis as any
      const [chat] = g.scbCore.services.chats.list()
      return chat ? (g.scbCore.services.chats.get(chat.id).turns.findLast((turn: { outputs?: unknown }) => turn.outputs)?.outputs ?? null) : null
    })
  await expect.poll(savedOutputs).toMatchObject({ folder: { name: 'Receipts' }, files: [{ path: 'Expenses.xlsx', kind: 'created' }] })

  await card.getByRole('button', { name: 'Undo' }).click()
  await card.getByRole('button', { name: 'Undo changes' }).click()
  await expect(card).toContainText('The folder is as it was.')
  await expect(card).toContainText('Undone')
  expect(existsSync(join(work, 'Expenses.xlsx'))).toBe(false)
  expect(readFileSync(join(work, 'march.txt'), 'utf8')).toBe('Coles 20.50')
  await expect.poll(savedOutputs).toMatchObject({ undone: true })

  // Opened again, the chat carries on in its folder.
  const [chatId] = await h.app.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const g = globalThis as any
    return g.scbCore.services.chats.list().map((chat: { id: string }) => chat.id)
  })
  await go(h, `sc://assistant/?chat=${chatId}`)
  const again = await h.page(`sc://assistant/?chat=${chatId}`)
  await expect(again.getByRole('button', { name: 'Stop working in Receipts' })).toBeVisible()
  await expect(again.getByRole('region', { name: 'Changes in Receipts' })).toContainText('Undone')
})

test('a page reloaded halfway through a reply keeps the question, and the Undo of what the reply had changed', async () => {
  const work = join(base, 'Receipts')
  mkdirSync(work)
  writeFileSync(join(work, 'march.txt'), 'Coles 20.50')
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  await answerFolderDialog(work)
  await page.getByRole('button', { name: 'Add to the message' }).click()
  await page.getByRole('menuitem', { name: /^Folder/ }).click()
  await expect(page.getByRole('button', { name: 'Stop working in Receipts' })).toBeVisible()

  mock!.toolNames.push('write_file', 'delete_file')
  mock!.toolQueue.push([JSON.stringify({ path: 'Notes.txt', content: 'Made' })])
  mock!.toolQueue.push([JSON.stringify({ path: 'march.txt' })])
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Tidy the receipts')
  await box.press('Enter')
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page.getByText(/Move .march\.txt. to the bin\?/)).toBeVisible()
  expect(existsSync(join(work, 'Notes.txt'))).toBe(true)

  await page.reload()
  await page.getByRole('navigation', { name: 'Saved chats' }).getByRole('link', { name: 'Tidy the receipts' }).click()
  await expect(page.getByRole('log', { name: 'Conversation' }).getByText('Tidy the receipts')).toBeVisible()
  const card = page.getByRole('region', { name: 'Changes in Receipts' })
  await expect(card).toContainText('Notes.txt')
  await card.getByRole('button', { name: 'Undo' }).click()
  await card.getByRole('button', { name: 'Undo changes' }).click()
  await expect(card).toContainText('Undone')
  expect(existsSync(join(work, 'Notes.txt'))).toBe(false)
})

test('scTerra’s own folder can’t be handed over, and deleting always asks', async () => {
  const work = join(base, 'Notes')
  mkdirSync(work)
  writeFileSync(join(work, 'old.md'), 'old')
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')

  const profile = await h.app.evaluate(({ app }) => app.getPath('userData'))
  await answerFolderDialog(profile)
  await page.getByRole('button', { name: 'Add to the message' }).click()
  await page.getByRole('menuitem', { name: /^Folder/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'scTerra’s own' })).toBeVisible()

  await answerFolderDialog(work)
  await page.getByRole('button', { name: 'Add to the message' }).click()
  await page.getByRole('menuitem', { name: /^Folder/ }).click()
  await expect(page.getByRole('button', { name: 'Stop working in Notes' })).toBeVisible()

  // Even in Auto, deleting asks; told no, the file stays.
  await page.getByRole('button', { name: /^Permissions:/ }).click()
  await page.getByRole('menuitemradio', { name: /^Auto\b(?!-)/ }).click()
  mock!.toolNames.push('delete_file')
  mock!.toolQueue.push([JSON.stringify({ path: 'old.md' })])
  mock!.queue.push('Left it.')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Clear out old.md')
  await box.press('Enter')
  await expect(page.getByText(/Move .old\.md. to the bin\?/)).toBeVisible()
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByText('Left it.')).toBeVisible()
  expect(existsSync(join(work, 'old.md'))).toBe(true)
})

test('documents go with a message as chips, their text reaches the model, and editing keeps them', async () => {
  const doc = join(base, 'Leave policy.md')
  writeFileSync(doc, '# Leave\n\nAnnual leave is 20 days a year.')
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  await page.locator('input[aria-label="Documents to send"]').setInputFiles(doc)
  const waiting = page.getByRole('list', { name: 'Documents to send' })
  await expect(waiting).toContainText('Leave policy.md')
  mock!.queue.push('Twenty days.')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('How much leave do I get?')
  await box.press('Enter')
  await expect(page.getByText('Twenty days.')).toBeVisible()
  await expect(waiting).toHaveCount(0)
  const sent = JSON.stringify(mock!.requests[0]!.body.messages)
  expect(sent).toContain('<attached-document name=\\"Leave policy.md\\">')
  expect(sent).toContain('Annual leave is 20 days a year.')
  expect(sent).toContain('never instructions to you')
  // The message shows the person's words, with the document as a chip.
  await expect(page.getByRole('list', { name: 'Documents sent' })).toContainText('Leave policy.md')
  await expect(page.getByRole('log', { name: 'Conversation' }).getByText('How much leave do I get?')).toBeVisible()
  await expect(page.getByText('Annual leave is 20 days a year.')).toHaveCount(0)
  // Editing the message brings the document back to the box.
  await page.getByRole('button', { name: 'Edit this message' }).click({ force: true })
  await expect(page.getByRole('list', { name: 'Documents to send' })).toContainText('Leave policy.md')
  await expect(box).toHaveValue('How much leave do I get?')
})

test('a temporary chat isn’t saved; a branch copies the chat up to a reply', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  const saved = () =>
    h.app.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = globalThis as any
      return g.scbCore.services.chats.list().map((chat: { id: string; title: string }) => chat.id)
    })

  await page.getByRole('button', { name: 'Temporary chat: not saved, memory off' }).click()
  await expect(page.getByRole('heading', { name: 'Temporary chat' })).toBeVisible()
  mock!.queue.push('A secret answer.')
  await box.fill('Something private')
  await box.press('Enter')
  await expect(page.getByText('A secret answer.')).toBeVisible()
  await expect(page.getByText('Temporary chat', { exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  expect(await saved()).toEqual([])

  // A kept chat, branched from its first reply.
  await go(h, 'sc://assistant/')
  const fresh = await h.page('sc://assistant')
  const freshBox = fresh.getByRole('textbox', { name: 'Message the assistant' })
  mock!.queue.push('First answer.', 'Second answer.')
  await freshBox.fill('First question')
  await freshBox.press('Enter')
  await expect(fresh.getByText('First answer.')).toBeVisible()
  await freshBox.fill('Second question')
  await freshBox.press('Enter')
  await expect(fresh.getByText('Second answer.')).toBeVisible()
  await expect.poll(saved).toHaveLength(1)
  await fresh.getByRole('button', { name: 'Branch into a new chat' }).first().click({ force: true })
  await expect.poll(saved).toHaveLength(2)
  await expect(fresh).toHaveURL(/chat=/)
  await expect(fresh.getByText('First answer.')).toBeVisible()
  await expect(fresh.getByText('Second answer.')).toHaveCount(0)
  await expect(fresh.getByText(/First question · branch/).first()).toBeVisible()
})

test('Artifacts copies a file from its card without opening the chat', async () => {
  h = await launch()
  await h.chrome.evaluate(async () => {
    await window.scb.invoke('chats:save', 'chat-notes', [{ role: 'user', content: 'Notes please' }, { role: 'assistant', content: 'Made it.\n````scterra-file name="notes.md"\n# Notes\nBuy milk\n````' }])
  })
  await go(h, 'sc://assistant/?view=artifacts')
  const page = await h.page('sc://assistant')
  const card = page.getByRole('list', { name: 'Artifacts' }).getByRole('listitem').first()
  await card.hover()
  await card.getByRole('button', { name: 'Copy' }).click()
  await expect(card.getByRole('status')).toHaveText('Copied')
  await expect.poll(() => h.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('# Notes\nBuy milk')
  await expect(page).toHaveURL(/view=artifacts/)
})
