import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, serveSite, setSetting, titled, type Harness } from './app'

// Found by reading every screen after the scStudios overhaul: small things that each lost someone's place.

let h: Harness
let mock: AiMock | null = null

test.beforeEach(async () => {
  h = await launch()
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock?.server.closeAllConnections()
  mock?.server.close()
  mock = null
})

/** Sets up the mock model in sc://ai, which has to be the tab in front. */
async function addModel() {
  mock ??= await startAiMock()
  const ai = await h.page('sc://ai')
  await ai.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await ai.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await ai.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await ai.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
  await ai.getByRole('button', { name: 'Add provider' }).click()
  await expect(ai.getByText('Connected, 1 model available')).toBeVisible()
  await ai.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption('mock-model')
}

type Bridge = { scbInternal: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> } }

/** A saved chat too long for any window. */
const saveLongChat = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    const turns = Array.from({ length: 20 }, (_, at) => [
      { role: 'user', content: `Question ${at}` },
      { role: 'assistant', content: `Answer ${at}, with some words to it. `.repeat(30) }
    ]).flat()
    await (window as unknown as Bridge).scbInternal.invoke('chats:save', id, turns)
  }, id)

test('History keeps its search box and Bookmarks keeps up with other tabs', async () => {
  const site = await serveSite({ '/a': titled('Alpha page'), '/b': titled('Beta page'), '/c': titled('Gamma page') })
  await go(h, site.url('/a'))
  await expect(activeTab(h)).toContainText('Alpha page')
  await go(h, 'sc://history')
  const page = await h.page('sc://history')
  const box = page.getByRole('textbox', { name: 'Search history' })
  await box.fill('zzz')
  await expect(page.getByText('Nothing matches that search.')).toBeVisible()
  await box.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await expect(page.getByRole('link', { name: 'Alpha page' })).toBeVisible()
  await page.keyboard.type('Alp')
  await expect(box).toHaveValue('Alp')
  await box.fill('')

  // What happens in other tabs meanwhile shows on coming back, in History and in Bookmarks.
  await go(h, 'sc://bookmarks')
  const bookmarks = await h.page('sc://bookmarks')
  await expect(bookmarks.getByText('to bookmark it')).toBeVisible()
  await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url('/b'))
  await expect(activeTab(h)).toContainText('Beta page')
  await h.chrome.getByRole('button', { name: 'Bookmark this page' }).click()
  await h.chrome.getByRole('tab', { name: 'Bookmarks' }).click()
  await bookmarks.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(bookmarks.getByRole('link', { name: 'Beta page' })).toBeVisible()
  await go(h, 'sc://history')
  const history = await h.page('sc://history')
  await expect(history.getByRole('link', { name: 'Beta page' })).toBeVisible()
  await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url('/c'))
  await expect(activeTab(h)).toContainText('Gamma page')
  await h.chrome.getByRole('tab', { name: 'History' }).click()
  await history.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  // Three pages from one site fold into its row.
  await expect(history.getByRole('button', { name: /3 pages/ })).toBeVisible()
  site.server.close()
})

test('a menu left with Escape gives the keys back to the button that opened it', async () => {
  await go(h, 'sc://newtab')
  const page = await h.page('sc://newtab')
  const briefs = page.getByRole('button', { name: 'Briefs' })
  await briefs.press('Enter')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'All briefs' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(briefs).toBeFocused()

  const { newTab } = (await h.chrome.evaluate(() => window.scb.invoke('settings:get'))) as { newTab: object }
  await setSetting(h, { newTab: { ...newTab, links: [{ title: 'Example', url: 'https://example.com/' }] } })
  await page.reload()
  const shortcut = page.getByRole('link', { name: 'Example' })
  await shortcut.press('Shift+F10')
  await expect(page.getByRole('menuitem', { name: 'Unpin' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(shortcut).toBeFocused()

  await saveLongChat(page, 'long')
  await go(h, 'sc://assistant')
  const chat = await h.page('sc://assistant')
  const options = chat.getByRole('button', { name: 'Chat options' })
  await options.press('Enter')
  await expect(chat.getByRole('menu', { name: /^Options for Question 0/ })).toBeVisible()
  await chat.keyboard.press('ArrowDown')
  await expect(chat.getByRole('menuitem', { name: 'Star' })).toBeFocused()
  await chat.keyboard.press('Escape')
  await expect(options).toBeFocused()
  // Pressed again with the mouse, the button closes what it opened.
  await options.click()
  await expect(chat.getByRole('menu')).toBeVisible()
  await options.click()
  await expect(chat.getByRole('menu')).toHaveCount(0)
})

test('every colour to pick from shows where the keyboard is', async () => {
  /** The outline of what has the keyboard, or of the swatch around it, once it has faded in. */
  const ring = (page: Page) =>
    page.evaluate(async () => {
      const at = document.activeElement!
      const drawn = at.closest('label') ?? at
      await Promise.all(drawn.getAnimations().map((one) => one.finished))
      const { outlineColor, outlineWidth } = getComputedStyle(drawn)
      return `${outlineWidth} ${outlineColor}`
    })
  await go(h, 'sc://design/#colour')
  const design = await h.page('sc://design')
  const sidebar = design.getByRole('radiogroup', { name: 'Sidebar colour' })
  await sidebar.getByRole('radio', { name: 'Default', exact: true }).focus()
  // One Tab stop, with the arrow keys going along it.
  for (const name of ['Sand', 'Rose', 'Amber', 'Sage', 'Ocean', 'Iris', 'Slate']) {
    await design.keyboard.press('ArrowRight')
    await expect(sidebar.getByRole('radio', { name, exact: true })).toBeFocused()
    expect(await ring(design)).toMatch(/^3px rgb\(/)
  }
  await design.keyboard.press('Tab')
  await expect(design.locator('input[type="color"]')).toBeFocused()
  expect(await ring(design)).toMatch(/^3px rgb\(/)

  // New Tab's own colour, and what a screenshot is marked with, pick the same way.
  const { newTab } = (await h.chrome.evaluate(() => window.scb.invoke('settings:get'))) as { newTab: object }
  await setSetting(h, { newTab: { ...newTab, background: 'color', color: '#2f3b45' } })
  await go(h, 'sc://newtab/?customise')
  const tab = await h.page('sc://newtab')
  await tab.getByRole('button', { name: 'Background colour' }).click()
  await tab.getByRole('slider', { name: 'Hue' }).focus()
  await tab.keyboard.press('Tab')
  expect(await tab.evaluate(() => document.activeElement!.getAttribute('aria-label'))).toMatch(/^Use #/)
  expect(await ring(tab)).toMatch(/^3px rgb\(/)
  await h.app.evaluate(() => (globalThis as unknown as { scbActions: { screenshotMarkup(): void } }).scbActions.screenshotMarkup())
  const markup = await h.page('sc://markup')
  await markup.getByRole('radio', { name: 'Colour #e5484d' }).focus()
  await markup.keyboard.press('ArrowRight')
  await expect(markup.getByRole('radio', { name: 'Colour #f5a524' })).toBeFocused()
  expect(await ring(markup)).toMatch(/^3px rgb\(/)
})

test('the PDF print box takes the keyboard, and says so when it couldn’t save', async () => {
  const site = await serveSite({})
  await go(h, site.url('/report.pdf'))
  const page = await h.page('sc://pdf')
  await expect(page.getByRole('toolbar', { name: 'PDF' })).toContainText('of 1')
  const zoom = page.getByRole('button', { name: 'Zoom in' })
  const box = page.getByRole('dialog', { name: 'Print' })
  await zoom.focus()
  await page.keyboard.press('Control+p')
  await expect(box).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(box.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await expect(zoom).toBeFocused()

  await page.keyboard.press('Control+p')
  const gone = join(mkdtempSync(join(tmpdir(), 'scb-print-')), 'gone', 'all.pdf')
  await h.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog
  }, gone)
  await box.getByRole('combobox', { name: 'Destination' }).selectOption('pdf')
  await box.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(box.getByRole('alert')).toContainText('ENOENT')
  site.server.close()
})

test('the assistant notices a model set up in another tab, and a long chat opens at its newest message', async () => {
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  await expect(page.getByRole('heading', { name: 'Set up AI to start chatting' })).toBeVisible()
  await page.getByRole('button', { name: 'Set up AI' }).click()
  await addModel()
  await h.chrome.getByRole('tab', { name: 'Assistant' }).click()
  // Playwright keeps every page visible, so coming back is said by hand.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByRole('textbox', { name: 'Message the assistant' })).toBeVisible()
  // The question Full auto asks, answered with Cancel, gives the keys back to where it was picked.
  const permissions = page.getByRole('button', { name: 'Permissions: Ask first' })
  await permissions.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(permissions).toBeFocused()

  await saveLongChat(page, 'long')
  await go(h, 'sc://assistant/?chat=long')
  const opened = await h.page('chat=long')
  const newest = opened.getByRole('log', { name: 'Conversation' }).getByText('Question 19')
  await expect(newest).toBeInViewport()
  // Away and back, it's still there rather than at the first message.
  await opened.getByRole('tab', { name: 'Code' }).click()
  await opened.getByRole('tab', { name: 'Chat' }).click()
  await expect(newest).toBeInViewport()
  await opened.getByRole('button', { name: 'Artifacts' }).click()
  await opened.getByRole('button', { name: 'Artifacts' }).click()
  await expect(newest).toBeInViewport()

  // The side panel the same, on opening a saved chat and on opening the panel again.
  await go(h, 'sc://newtab')
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  const panel = h.chrome.getByRole('complementary', { name: 'Assistant' })
  await panel.getByRole('region', { name: 'Recent chats' }).getByRole('button', { name: /^Question 0/ }).click()
  await expect(panel.getByText('Question 19')).toBeInViewport()
  await panel.getByRole('button', { name: 'Close assistant' }).click()
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await expect(panel.getByText('Question 19')).toBeInViewport()

  // Its list of tabs to mention scrolls with the arrow keys, so what Enter would pick is always in sight.
  const site = await serveSite(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`/${i}`, titled(`Page ${i}`)])))
  for (let i = 0; i < 9; i++) await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url(`/${i}`))
  await expect(activeTab(h)).toContainText('Page 8')
  const ask = panel.getByRole('textbox')
  await ask.fill('@Page')
  const tabs = panel.getByRole('listbox')
  await expect(tabs.getByRole('option').nth(7)).toBeAttached()
  for (let at = 0; at < 7; at++) await ask.press('ArrowDown')
  await expect(tabs.getByRole('option').nth(7)).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 })
  site.server.close()
})

test('a chat’s summary never goes with another chat, and ↑ leaves a waiting picture alone', async () => {
  await go(h, 'sc://ai')
  await addModel()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  for (const word of ['One', 'Two', 'Three']) {
    mock!.queue.push(`${word} answered.`)
    await box.fill(`${word}?`)
    await box.press('Enter')
    await expect(page.getByText(`${word} answered.`)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  }
  await page.locator('input[type="file"][aria-label="Photos to send"]').setInputFiles([
    { name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }
  ])
  const photos = page.getByRole('list', { name: 'Photos to send' })
  await expect(photos.getByRole('listitem')).toHaveCount(1)
  await box.press('ArrowUp')
  await expect(photos.getByRole('listitem')).toHaveCount(1)
  await expect(page.getByText('Three answered.')).toBeVisible()
  await page.getByRole('button', { name: 'Remove photo 1' }).click()

  // The summary is still being written when a chat is started in a project.
  let write = () => {}
  mock!.hold = new Promise((resolve) => (write = resolve))
  const before = mock!.requests.length
  await box.fill('/compact')
  await box.press('Enter')
  await expect.poll(() => mock!.requests.length).toBe(before + 1)
  mock!.hold = null
  await page.getByRole('button', { name: 'Projects' }).click()
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('form', { name: 'New project' }).getByRole('textbox', { name: 'Project name' }).fill('Kitchen')
  await page.getByRole('button', { name: 'Create project' }).click()
  mock!.queue.push('Bench answered.')
  const start = page.getByRole('textbox', { name: 'Start a chat in Kitchen' })
  await start.fill('How long is the bench?')
  await start.press('Enter')
  await expect(page.getByText('Bench answered.')).toBeVisible()
  mock!.queue.push('They counted to three.')
  write()
  await expect(page.getByText('Summing up the chat so far…')).toHaveCount(0)
  mock!.queue.push('Sink answered.')
  await box.fill('And the sink?')
  await box.press('Enter')
  await expect(page.getByText('Sink answered.')).toBeVisible()
  const sent = JSON.stringify(mock!.requests.at(-1)!.body.messages)
  expect(sent).not.toContain('They counted to three.')
  expect(sent).toContain('How long is the bench?')
})

test('stopping Terra Code closes what it was asking, and Esc in Chat leaves its work alone', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'scb-terra-'))
  writeFileSync(join(folder, 'a.txt'), 'hello\n')
  await go(h, 'sc://ai')
  await addModel()
  await setSetting(h, { coderFolder: folder, coderMode: 'edits', coderNotify: false })
  await go(h, 'sc://assistant/?mode=code')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Describe a change' })
  mock!.queue.push(`Working.\n\`\`\`tool\n${JSON.stringify({ tool: 'ask', questions: [{ question: 'Which colour?', options: [{ label: 'Red' }, { label: 'Blue' }] }] })}\n\`\`\``)
  // The list of commands is longer than its box, and follows the arrow keys down it.
  await box.fill('/')
  const commands = page.getByRole('listbox', { name: 'Commands' })
  await expect(commands.getByRole('option')).toHaveCount(12)
  for (let at = 0; at < 11; at++) await box.press('ArrowDown')
  await expect(commands.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 })
  await expect(commands.getByRole('option').last()).toHaveAttribute('aria-selected', 'true')
  await box.fill('')
  // Its command palette, left with Escape, gives the keys back.
  await page.keyboard.press('Control+Shift+P')
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0)
  await expect(box).toBeFocused()
  await box.fill('Paint it')
  await box.press('Enter')
  const question = page.getByRole('group', { name: 'Terra Code is asking' })
  await expect(question).toBeVisible()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByText('Stopped.')).toBeVisible()
  await expect(question).toHaveCount(0)
  await expect(page.getByText('Skipped: Which colour?')).toBeVisible()

  // Working on behind Chat, it isn't what Esc or its own keys there are for.
  await setSetting(h, { coderMode: 'auto' })
  await page.reload()
  mock!.queue.push(`Working.\n\`\`\`tool\n${JSON.stringify({ tool: 'run', command: 'sleep 3 && echo painted > b.txt' })}\n\`\`\``, 'It is painted.')
  await box.fill('Paint it now')
  await box.press('Enter')
  await expect(page.getByText('sleep 3')).toBeVisible()
  await page.getByRole('tab', { name: 'Chat' }).click()
  await page.getByRole('button', { name: 'Projects' }).focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Shift+P')
  await page.getByRole('tab', { name: 'Code' }).click()
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0)
  await expect(page.getByText('It is painted.')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('Stopped.')).toHaveCount(0)
  rmSync(folder, { recursive: true, force: true })
})

test('New Tab’s focus timer moves on with the round, rather than counting past its end', async () => {
  await h.app.evaluate(() => {
    const { services, study } = (globalThis as unknown as { scbCore: { services: { kv: { set: (key: string, value: unknown) => void } }; study: { tick: () => void } } }).scbCore
    const now = Date.now()
    services.kv.set('study:subjects', [{ id: 's', name: 'Reading', hue: 200 }])
    services.kv.set('study:running', { subjectId: 's', startedAt: now - 60_000, endsAt: now + 4000, round: 1, rounds: 1 })
    services.kv.set('study:heartbeat', now)
    setTimeout(() => study.tick(), 4050)
  })
  const config = await h.chrome.evaluate(() => window.scb.invoke('settings:get').then((settings) => (settings as { newTab: object }).newTab))
  await setSetting(h, { newTab: { ...config, widgets: [{ id: 'focus', size: 'full' }] } })
  await go(h, 'sc://newtab')
  const page = await h.page('sc://newtab')
  await expect(page.getByRole('button', { name: 'Stop Reading' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start Reading' })).toBeVisible({ timeout: 10_000 })
})
