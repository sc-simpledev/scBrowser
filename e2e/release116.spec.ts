import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, newProfile, serveSite, titled, type Harness, type Site } from './app'

let h: Harness
let mock: AiMock | null = null
let site: Site
let base: string

test.beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'scb-116-'))
  site = await serveSite({
    '/tides': titled('Reading the tides', '<p>Tides rise and fall twice a day.</p>'),
    '/moon': titled('The moon and the sea', '<p>The moon pulls the sea.</p>')
  })
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.close()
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

const panel = () => h.chrome.getByRole('complementary', { name: 'Assistant' })
const composer = () => panel().getByRole('textbox', { name: 'Message the assistant' })

/** Picks out words in the newest reply, as dragging over them would, and lets the mouse go. */
const selectInReply = (page: Page, words: string) =>
  page.evaluate((wanted) => {
    const replies = [...document.querySelectorAll('[data-reply]')]
    const reply = replies.at(-1)!
    const walker = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(wanted)
      if (at === -1) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + wanted.length)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      reply.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      return true
    }
    return false
  }, words)

test('the side panel: ↑ brings the last message back, each chat keeps its own draft, the model shows, and a new page is pointed out', async () => {
  h = await launch()
  await addProvider()
  await go(h, site.url('/tides'))
  await expect(activeTab(h)).toHaveText('Reading the tides')
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await expect(composer()).toBeVisible()

  mock!.queue.push('Tides come twice a day.')
  await composer().fill('What is this about?')
  await composer().press('Enter')
  const log = panel().getByRole('log', { name: 'Conversation' })
  await expect(log).toContainText('Tides come twice a day.')
  // The model is named once, under the box: a reply only names it when another one wrote it (release117).
  await expect(panel().getByTitle('The model it uses. Change it in AI setup.')).toHaveText('mock-model')
  await expect(log.getByTitle('The model that wrote this reply')).toHaveCount(0)
  // So it can be read aloud.
  await expect(log.getByRole('button', { name: 'Read aloud' })).toHaveCount(1)

  // ↑ in the empty box takes the message back out to change, with its reply.
  await composer().press('ArrowUp')
  await expect(composer()).toHaveValue('What is this about?')
  await expect(log).not.toContainText('Tides come twice a day.')
  mock!.queue.push('They rise and fall with the moon.')
  await composer().fill('Why do tides happen?')
  await composer().press('Enter')
  await expect(log).toContainText('They rise and fall with the moon.')
  expect(mock!.requests.at(-1)!.body.messages!.map((message) => message.content).join('\n')).not.toContain('What is this about?')

  // Half a message typed here waits while another chat is open, and comes back with this one.
  await composer().fill('And in winter')
  await panel().getByRole('button', { name: 'New chat' }).click()
  await expect(composer()).toHaveValue('')
  await composer().fill('Something else')
  await panel().getByRole('region', { name: 'Recent chats' }).getByRole('button', { name: /Why do tides happen/ }).click()
  await expect(log).toContainText('They rise and fall with the moon.')
  await expect(composer()).toHaveValue('And in winter')
  await composer().fill('')

  // Moved to another page, the panel says the next message reads that one, with a way to start afresh.
  await go(h, site.url('/moon'))
  await expect(activeTab(h)).toHaveText('The moon and the sea')
  await expect(panel().getByText('Now on The moon and the sea')).toBeVisible()
  await panel().getByRole('button', { name: 'New chat about it' }).click()
  await expect(log).not.toContainText('They rise and fall with the moon.')
  await expect(panel().getByText('Now on The moon and the sea')).toHaveCount(0)
})

test('the assistant page: a long paste goes as a document and can come back, its size shows, and words in a reply can be asked about', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })

  const long = Array.from({ length: 400 }, (_, index) => `Row ${index + 1}: a line of notes I copied from somewhere.`).join('\n')
  await box.focus()
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, long)
  const documents = page.getByRole('list', { name: 'Documents to send' })
  await expect(documents).toContainText('Pasted text.txt')
  await expect(box).toHaveValue('')
  // Big enough that the box says how big, before it goes.
  await expect(page.getByText(/^About [\d.]+k tokens$/)).toBeVisible()

  // Put back in the box, as typed.
  await documents.getByRole('button', { name: 'Put it in the box instead' }).click()
  await expect(documents).toHaveCount(0)
  await expect(box).toHaveValue(long)
  await box.fill('')
  await expect(page.getByText(/^About [\d.]+k tokens/)).toHaveCount(0)

  mock!.queue.push('The tide turns every six hours or so.')
  await box.fill('When does the tide turn?')
  await box.press('Enter')
  await expect(page.getByText('The tide turns every six hours or so.')).toBeVisible()
  await expect(page.getByTitle('The model chats use')).toHaveText('mock-model')

  // Words picked out of the reply become a quote in the box, to ask about.
  expect(await selectInReply(page, 'every six hours')).toBe(true)
  await page.getByRole('button', { name: 'Ask about this' }).click()
  await expect(box).toHaveValue('> every six hours\n\n')
  await expect(box).toBeFocused()
  await expect(page.getByRole('button', { name: 'Ask about this' })).toHaveCount(0)
})

/** The folder dialog, answered with this folder, as the person picking it would. */
const answerFolderDialog = (path: string) =>
  h.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [picked] })) as typeof dialog.showOpenDialog
  }, path)

test('Plan only changes nothing in the folder, and one file can be put back on its own', async () => {
  const work = join(base, 'Trip')
  mkdirSync(work)
  writeFileSync(join(work, 'notes.md'), 'Pack a coat')
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })

  await answerFolderDialog(work)
  await page.getByRole('button', { name: 'Add to the message' }).click()
  await page.getByRole('menuitem', { name: /^Folder/ }).click()
  await expect(page.getByRole('button', { name: 'Stop working in Trip' })).toBeVisible()

  // Plan only is the first choice, and the model is only offered tools that look.
  await page.getByRole('button', { name: /^Permissions:/ }).click()
  await page.getByRole('menuitemradio', { name: /^Plan only/ }).click()
  await expect(page.getByRole('button', { name: 'Permissions: Plan only' })).toBeVisible()
  mock!.toolNames.push('write_file')
  mock!.toolQueue.push([JSON.stringify({ path: 'Plan.md', content: '# Plan' })])
  mock!.queue.push('I would make Plan.md with your packing list.')
  await box.fill('Make me a packing plan')
  await box.press('Enter')
  await expect(page.getByText('I would make Plan.md with your packing list.')).toBeVisible()
  const offered = mock!.requests.at(-2)!.body.tools!.map((tool) => tool.function?.name)
  expect(offered).toEqual(expect.arrayContaining(['list_files', 'read_file']))
  expect(offered).not.toContain('write_file')
  // Even a call to a tool it wasn't offered changes nothing, and asks nothing.
  expect(existsSync(join(work, 'Plan.md'))).toBe(false)
  await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0)
  expect(JSON.stringify(mock!.requests.at(-1)!.body.messages)).toContain('Plan only')

  // In Auto-edit it makes two files; one can be put back while the other stays.
  await page.getByRole('button', { name: /^Permissions:/ }).click()
  await page.getByRole('menuitemradio', { name: /^Auto-edit/ }).click()
  mock!.toolNames.push('write_file', 'write_file')
  mock!.toolQueue.push([JSON.stringify({ path: 'Plan.md', content: '# Plan' })])
  mock!.toolQueue.push([JSON.stringify({ path: 'notes.md', content: 'Pack a coat and boots' })])
  mock!.queue.push('Made the plan and added boots.')
  await box.fill('Go ahead')
  await box.press('Enter')
  await expect(page.getByText('Made the plan and added boots.')).toBeVisible()
  const card = page.getByRole('region', { name: 'Changes in Trip' })
  await expect(card).toContainText('Plan.md')
  await expect(card).toContainText('notes.md')
  await card.getByRole('button', { name: 'Undo notes.md' }).click()
  await expect(card).toContainText('put back')
  expect(readFileSync(join(work, 'notes.md'), 'utf8')).toBe('Pack a coat')
  expect(readFileSync(join(work, 'Plan.md'), 'utf8')).toBe('# Plan')
  // The rest can still be undone together.
  await card.getByRole('button', { name: 'Undo', exact: true }).click()
  await card.getByRole('button', { name: 'Undo changes' }).click()
  await expect(card).toContainText('The folder is as it was.')
  expect(existsSync(join(work, 'Plan.md'))).toBe(false)
})

test('after an update, more scTerra AI is offered once, and the default browser and the Discord raise its limits (1.1.6)', async () => {
  mock = await startAiMock()
  const profile = newProfile()
  const env = { SCTERRA_AI_URL: `${mock.url}/v1`, SCB_BONUS: '1' }
  h = await launch(profile, [], env)
  // As if scTerra had last started as 1.1.5.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await h.app.evaluate(() => (globalThis as any).scbAi.kv.set('app:last-version', '1.1.5'))
  await h.close()

  h = await launch(profile, [], env)
  const page = await h.page('sc://ai')
  const card = page.locator('#bonus')
  await expect(card).toContainText('More scTerra AI')
  await expect(card).toBeInViewport()
  // A development build can't make itself the default, and says why.
  const make = card.getByRole('button', { name: 'Make default' })
  await expect(make).toBeDisabled()
  await expect(make).toHaveAttribute('title', 'Only an installed scTerra can be the default browser.')
  await expect(card.getByRole('status')).toHaveText('scTerra AI gives you its usual daily limits.')

  // The Discord invitation opens in a tab and is noted, but only counts on top of the default browser.
  await card.getByRole('button', { name: 'Join on Discord' }).click()
  await expect(card.getByText('Joined', { exact: true })).toBeVisible()
  await expect(h.chrome.getByRole('combobox', { name: 'Search or enter address' })).toHaveValue('https://discord.gg/mPSefhTMD')
  await expect(card.getByRole('status')).toHaveText('scTerra AI gives you its usual daily limits.')

  // No header goes to scTerra AI until scTerra is the default browser…
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  const panel = h.chrome.getByRole('complementary', { name: 'Assistant' })
  await panel.getByRole('button', { name: 'Use scTerra AI' }).click()
  const composer = panel.getByRole('textbox', { name: 'Message the assistant' })
  await composer.fill('Hello')
  await composer.press('Enter')
  await expect(panel.getByText('Hello there')).toBeVisible()
  expect(mock.requests.at(-1)?.headers['x-scterra-boost']).toBeUndefined()

  // …and then it says both, for ten times the limits.
  await h.app.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bonus = (globalThis as any).scbCore.aiBonus
    bonus.host.isProtocolDefault = () => true
    await bonus.refresh()
  })
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(card.getByRole('status')).toHaveText('scTerra AI now gives you 10× its usual daily limits.')
  await expect(card.getByText('Default browser', { exact: true })).toBeVisible()
  await composer.fill('Again')
  await composer.press('Enter')
  await expect.poll(() => mock!.requests.at(-1)?.headers['x-scterra-boost']).toBe('default, discord')
  await h.close()

  // Said once: the next start doesn't open it again.
  h = await launch(profile, [], env)
  await h.chrome.getByRole('tab').first().waitFor()
  await new Promise((resolve) => setTimeout(resolve, 1500))
  expect(h.app.windows().some((window) => window.url().startsWith('sc://ai'))).toBe(false)
})
