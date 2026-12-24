import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, serveSite, setSetting, titled, type Harness } from './app'

/** 1.2.2's bug hunt through Terra Code's screen. */
let h: Harness
let mock: AiMock
let folder = ''

test.beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'scb-ai122-'))
  writeFileSync(join(folder, 'a.txt'), 'hello\n')
  h = await launch()
  mock = await startAiMock()
  await go(h, 'sc://ai')
  const ai = await h.page('sc://ai')
  await ai.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await ai.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await ai.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await ai.getByRole('button', { name: 'Add provider' }).click()
  await expect(ai.getByText('Connected, 1 model available')).toBeVisible()
  await ai.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption('mock-model')
  await setSetting(h, { coderFolder: folder, coderMode: 'edits', saveChats: true, coderNotify: false, coderAutoName: false })
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock.server.closeAllConnections()
  mock.server.close()
  rmSync(folder, { recursive: true, force: true })
})

async function open(): Promise<Page> {
  await go(h, 'sc://assistant/?mode=code')
  return h.page('sc://assistant')
}
const box = (page: Page) => page.getByRole('textbox', { name: 'Describe a change' })
async function say(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
}
const sent = () => JSON.stringify(mock.requests.at(-1)!.body.messages)
const tool = (call: object) => `\`\`\`tool\n${JSON.stringify(call)}\n\`\`\``

test('a message that can’t go as things are stays in the box, with its picture', async () => {
  const page = await open()
  await say(page, '/cloud')
  await expect(page.getByText(/New tasks in this session run/)).toBeVisible()
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') })
  await expect(page.getByAltText('Picture 1')).toBeVisible()
  await say(page, 'Make it look like this')
  await expect(page.getByText(/Pictures can’t go to the cloud yet/)).toBeVisible()
  await expect(box(page)).toHaveValue('Make it look like this')
  await expect(page.getByAltText('Picture 1')).toBeVisible()
})

test('a pasted plan that starts with its title goes to the model, not into TERRA.md', async () => {
  const page = await open()
  await say(page, '# Dark mode\n\nAdd a switch to the settings page.')
  await expect(page.getByText('Hello there')).toBeVisible()
  expect(sent()).toContain('Add a switch to the settings page.')
  expect(existsSync(join(folder, 'TERRA.md'))).toBe(false)
  // One line is still a note.
  await say(page, '# tests need the database running')
  await expect(page.getByText('Added to TERRA.md: tests need the database running')).toBeVisible()
  expect(readFileSync(join(folder, 'TERRA.md'), 'utf8')).toContain('tests need the database running')
})

test('looking at an older session doesn’t move it to the top of the list', async () => {
  const page = await open()
  await say(page, 'The first session')
  await expect(page.getByText('Hello there')).toBeVisible()
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: 'New session' }).first().click()
  await say(page, 'The second session')
  await expect(page.getByText('Hello there')).toBeVisible()
  await page.waitForTimeout(700)
  const list = () => h.chrome.evaluate(async () => (await window.scb.invoke('chats:list')).map((chat) => ({ id: chat.id, title: chat.title })))
  const before = await list()
  expect(before.map((chat) => chat.title)).toEqual(['The second session', 'The first session'])
  await go(h, `sc://assistant/?mode=code&chat=${before[1]!.id}`)
  await expect(page.getByRole('log', { name: 'Terra Code' }).getByText('The first session')).toBeVisible()
  await page.waitForTimeout(1200)
  expect(await list()).toEqual(before)
})

test('the terminal of a session in a separate copy opens in that copy', async () => {
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: folder })
  git('init', '-q')
  git('add', '-A')
  git('commit', '-q', '-m', 'Start')
  const page = await open()
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: /New session in a separate copy/ }).click()
  await expect(page.getByRole('button', { name: /Separate copy on terra\// })).toBeVisible()
  await page.getByRole('button', { name: 'Terminal' }).click()
  const terminal = page.getByRole('region', { name: 'Terminal' })
  await expect(terminal.locator('header [title]').first()).not.toHaveAttribute('title', folder)
  await terminal.getByRole('textbox').pressSequentially('touch from-the-terminal\n')
  const where = await terminal.locator('header [title]').first().getAttribute('title')
  await expect.poll(() => existsSync(join(where!, 'from-the-terminal'))).toBe(true)
  expect(existsSync(join(folder, 'from-the-terminal'))).toBe(false)
})

test('two tabs whose titles aren’t in Latin letters both go with a message', async () => {
  // The test pages say no charset, so the titles are Новости and Погода by their numbers.
  const site = await serveSite({ '/one': titled('&#1053;&#1086;&#1074;&#1086;&#1089;&#1090;&#1080;', '<p>About rhubarb.</p>'), '/two': titled('&#1055;&#1086;&#1075;&#1086;&#1076;&#1072;', '<p>About cardamom.</p>') })
  await go(h, site.url('/one'))
  await h.chrome.getByRole('button', { name: 'New tab' }).first().click()
  await go(h, site.url('/two'))
  await h.chrome.getByRole('button', { name: 'New tab' }).first().click()
  const page = await open()
  await box(page).pressSequentially('Compare @tab:')
  await page.getByRole('option', { name: /Новости/ }).click()
  await box(page).pressSequentially('and @tab:')
  await page.getByRole('option', { name: /Погода/ }).click()
  await expect(page.getByRole('list', { name: 'Attached' }).getByRole('listitem')).toHaveCount(2)
  await box(page).press('Enter')
  await expect(page.getByText('Hello there')).toBeVisible()
  expect(sent()).toContain('rhubarb')
  expect(sent()).toContain('cardamom')
  site.server.close()
})

test('the preview shows the newest page at an address with a #, picks from lists, and is still heard after sleeping', async () => {
  const app = (version: number) => titled('Dev app', `<h1>Version ${version}</h1><label>Size <select onchange="console.error('size is ' + this.value)"><option value="s">Small</option><option value="l">Large</option></select></label>`)
  const pages = { '/': app(1) }
  const site = await serveSite(pages)
  try {
    const page = await open()
    const url = `${site.url('/').replace('127.0.0.1', 'localhost')}#/cart`
    mock.queue.push(tool({ tool: 'preview', action: 'open', url }), tool({ tool: 'preview', action: 'read' }), 'First look.')
    await say(page, 'check the app')
    await expect(page.getByText('First look.')).toBeVisible()
    expect(sent()).toContain('Version 1')

    pages['/'] = app(2)
    mock.queue.push(tool({ tool: 'preview', action: 'open', url }), tool({ tool: 'preview', action: 'read' }), 'Second look.')
    await say(page, 'and now')
    await expect(page.getByText('Second look.')).toBeVisible()
    expect(sent()).toContain('Version 2')

    // The tab sleeps, and the person opens it again.
    await h.app.evaluate(() => (globalThis as unknown as { scbTabs: { sleepOldest(count: number, idle: number, now: number): number } }).scbTabs.sleepOldest(9, 0, Date.now() + 1000))
    const preview = h.chrome.getByRole('tab', { name: /Dev app/ })
    await preview.click()
    await expect(preview).toHaveAttribute('aria-selected', 'true')
    await expect.poll(async () => (await h.page(site.url('/').replace('127.0.0.1', 'localhost'))).getByText('Version 2').isVisible()).toBe(true)
    await h.chrome.getByRole('tab').first().click()
    mock.queue.push(tool({ tool: 'preview', action: 'type', target: 'Size', text: 'Large' }), 'Picked.')
    await say(page, 'pick large')
    await page.getByRole('group', { name: 'Type into Size in the preview' }).getByRole('button', { name: 'Allow', exact: true }).click()
    await expect(page.getByText('Picked.')).toBeVisible()
    expect(sent()).toContain('Typed into select')
    expect(sent()).toContain('size is l')
  } finally {
    site.server.close()
  }
})

test('rewinding a message puts its picture back in the box too', async () => {
  const page = await open()
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') })
  await expect(page.getByAltText('Picture 1')).toBeVisible()
  mock.queue = ['A dot.']
  await say(page, 'What is this?')
  await expect(page.getByText('A dot.')).toBeVisible()
  await expect(page.getByAltText('Picture 1')).toHaveCount(0)
  await say(page, '/undo')
  await expect(page.getByText('Rewound the conversation.')).toBeVisible()
  await expect(box(page)).toHaveValue('What is this?')
  await expect(page.getByAltText('Picture 1')).toBeVisible()
})
