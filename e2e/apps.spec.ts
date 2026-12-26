import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, type Harness } from './app'

let h: Harness
let mock: AiMock | null = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>

// A real app on a real X11 display: only where LibreOffice is there to use. Nothing else is
// needed: scTerra's own X client does what xdotool once did.
const WRITER = '/usr/share/applications/libreoffice-writer.desktop'
const canRun = process.platform === 'linux' && !!process.env.DISPLAY && existsSync(WRITER)

// Other tests' windows share the display and come in front mid-run, and then input stops, as it
// should: the real app is only driven when this file runs on its own (--workers 1).
test.describe.configure({ retries: 1 })

test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  if (mock) {
    mock.server.closeAllConnections()
    mock.server.close()
    mock = null
  }
  try {
    execFileSync('pkill', ['-f', 'soffice'], { stdio: 'ignore' })
  } catch {}
})

async function addProvider(model = 'mock-model') {
  mock = await startAiMock()
  mock.model = model
  await go(h, 'sc://ai')
  const page = await h.page('sc://ai')
  await page.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await page.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await page.getByRole('combobox', { name: 'API format' }).selectOption('openai')
  await page.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
  await page.getByRole('button', { name: 'Add provider' }).click()
  await expect(page.getByText('Connected, 1 model available')).toBeVisible()
  await page.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption(model)
}

test('apps are on for a new profile, the first message says so once, and once off only the warning turns them back on', async () => {
  test.skip(process.platform !== 'linux' || !process.env.DISPLAY, 'The notice only shows where apps can be used')
  h = await launch(undefined, [], { SCB_E2E_APPS_NOTICE: '1' })
  await addProvider()
  expect(await main((g) => g.scbCore.services.settings.get().appControl)).toBe(true)
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  mock!.queue.push('Hello.')
  await box.fill('Hi')
  await box.press('Enter')
  await expect(page.getByText('Hello.')).toBeVisible()
  const notice = page.getByRole('region', { name: 'The assistant can use apps' })
  await expect(notice).toBeVisible()
  await expect(notice.getByText(/Very capable AI models can, rarely, try to get around limits like these/)).toBeVisible()
  // Said once: the next message has no notice of its own.
  mock!.queue.push('Again.')
  await box.fill('And again')
  await box.press('Enter')
  await expect(page.getByText('Again.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'The assistant can use apps' })).toHaveCount(1)

  // Turn off in Settings opens Settings at the switch.
  await notice.getByRole('button', { name: 'Turn off in Settings' }).click()
  const settings = await h.page('sc://settings')
  const toggle = settings.getByRole('switch', { name: 'Let it use apps' })
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect.poll(() => main((g) => g.scbCore.services.settings.get().appControl)).toBe(false)

  // A page asking for it directly gets nowhere: only the main process's dialog turns it back on.
  await main((g) => g.scbCore.services.settings.set({ appControl: true }))
  expect(await main((g) => g.scbCore.services.settings.get().appControl)).toBe(false)
  await h.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox
  })
  await toggle.click()
  await expect.poll(() => main((g) => g.scbCore.services.settings.get().appControl)).toBe(true)
})

test('with apps off, the chat offers no app tools', async () => {
  h = await launch()
  await addProvider()
  await main((g) => g.scbCore.services.settings.set({ appControl: false }))
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  mock!.queue.push('Nothing to open.')
  await page.getByRole('textbox', { name: 'Message the assistant' }).fill('Open Writer')
  await page.getByRole('textbox', { name: 'Message the assistant' }).press('Enter')
  await expect(page.getByText('Nothing to open.')).toBeVisible()
  const offered = mock!.requests.at(-1)!.body.tools?.map((tool) => tool.function?.name) ?? []
  expect(offered).not.toContain('open_app')
  // Tests see the notice only when they ask for it.
  await expect(page.getByRole('region', { name: 'The assistant can use apps' })).toHaveCount(0)
})

test('the assistant opens a real app and types in it, and a terminal asks with a warning first', async () => {
  test.skip(!canRun, 'Needs Linux with X11 and LibreOffice Writer')
  test.skip(test.info().config.workers > 1, 'Needs the display to itself: run this file with --workers 1')
  test.setTimeout(120_000)
  h = await launch()
  await addProvider()
  await h.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox
  })
  await main((g) => g.scbCore.services.settings.allowApps())
  await main((g) => g.scbCore.services.settings.set({ assistantPermission: 'auto' }))
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })

  // A terminal is risky (1.1.5): it asks with a warning first, even in Auto, and Decline keeps it shut.
  mock!.toolNames.push('open_app')
  mock!.toolQueue.push([JSON.stringify({ name: 'XTerm' })])
  mock!.queue.push('I won’t open a terminal.')
  await box.fill('Open a terminal')
  await box.press('Enter')
  const risky = page.getByRole('group', { name: 'Let the assistant open and use XTerm? It’s a risky app.' })
  await expect(risky).toBeVisible({ timeout: 15_000 })
  await expect(risky).toContainText('could run any command on your computer')
  // The warning reads as sentences, not as a command in code type.
  await expect(risky.locator('code')).toHaveCount(0)
  await risky.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByText('I won’t open a terminal.')).toBeVisible()
  expect(JSON.stringify(mock!.requests.at(-1)!.body.messages)).toContain('The person declined. Don')

  // Writer: asked once to open, then typing and keys go straight to its window in Auto.
  mock!.toolNames.push('open_app', 'use_app', 'use_app', 'use_app')
  mock!.toolQueue.push([JSON.stringify({ name: 'LibreOffice Writer' })])
  mock!.toolQueue.push([JSON.stringify({ action: 'type', text: 'Hello from scTerra' })])
  mock!.toolQueue.push([JSON.stringify({ action: 'key', key: 'ctrl+a' })])
  mock!.toolQueue.push([JSON.stringify({ action: 'key', key: 'ctrl+c' })])
  mock!.queue.push('Typed it.')
  await box.fill('Open Writer and type a hello')
  await box.press('Enter')
  await expect(page.getByRole('group', { name: 'Let the assistant open and use LibreOffice Writer?' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page.getByText('Typed it.')).toBeVisible({ timeout: 90_000 })
  // What was typed is in Writer, read back from the clipboard it copied to.
  await expect.poll(() => h.app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 20_000 }).toContain('Hello from scTerra')
  // Each step came back with a picture of the window.
  const asked = JSON.stringify(mock!.requests.at(-1)!.body.messages)
  expect(asked).toContain('data:image/jpeg;base64,')
  expect(asked).toContain('Untitled 1 - LibreOffice Writer')
  // The reply is over, so the app is let go.
  expect(await main((g) => g.scbCore.services.settings.get().appControl)).toBe(true)
})

test('an app can be always allowed from its question, then opens without one until it is taken back in Settings', async () => {
  test.skip(process.platform !== 'linux' || !process.env.DISPLAY, 'Reads a Linux desktop file')
  const data = mkdtempSync(join(tmpdir(), 'scb-apps-'))
  mkdirSync(join(data, 'applications'))
  // It leaves a line each time it's opened, and nothing on the screen.
  const opened = join(data, 'opened')
  const script = join(data, 'reefnotes')
  writeFileSync(script, `#!/bin/sh\necho once >> ${opened}\n`, { mode: 0o755 })
  writeFileSync(join(data, 'applications', 'reefnotes.desktop'), `[Desktop Entry]\nType=Application\nName=Reef Notes\nExec=${script}\n`)
  h = await launch(undefined, [], { XDG_DATA_HOME: data })
  // A model that can't see pictures only opens apps for the person, so no window has to be found.
  await addProvider('deepseek-chat')
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  const ask = async (reply: string) => {
    mock!.toolNames.push('open_app')
    mock!.toolQueue.push([JSON.stringify({ name: 'Reef Notes' })])
    mock!.queue.push(reply)
    await box.fill('Open Reef Notes')
    await box.press('Enter')
  }
  const times = () => (existsSync(opened) ? readFileSync(opened, 'utf8').trim().split('\n').length : 0)
  const question = page.getByRole('group', { name: 'Let the assistant open Reef Notes?' })

  await ask('Opened it.')
  await question.getByRole('button', { name: 'Always for Reef Notes' }).click()
  await expect(page.getByText('Opened it.')).toBeVisible()
  await expect.poll(times).toBe(1)
  await ask('Opened it again.')
  await expect(page.getByText('Opened it again.')).toBeVisible()
  await expect(question).toHaveCount(0)
  await expect.poll(times).toBe(2)

  await go(h, 'sc://settings/#ai')
  const settings = await h.page('sc://settings')
  const list = settings.getByRole('group', { name: 'Apps it opens without asking' })
  await expect(list).toContainText('Reef Notes')
  await list.getByRole('button', { name: 'Ask again for Reef Notes' }).click()
  await expect(list).toHaveCount(0)
  expect(await main((g) => g.scbCore.services.settings.get().appsAllowed)).toEqual([])
  await go(h, 'sc://assistant')
  await ask('Not this time.')
  await question.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByText('Not this time.')).toBeVisible()
  expect(times()).toBe(2)
})
