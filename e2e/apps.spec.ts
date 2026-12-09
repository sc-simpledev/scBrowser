import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, type Harness } from './app'

let h: Harness
let mock: AiMock | null = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>

const has = (program: string) => {
  try {
    execFileSync('which', [program], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
// A real app on a real X11 display: only where LibreOffice and xdotool are there to use.
const WRITER = '/usr/share/applications/libreoffice-writer.desktop'
const canRun = process.platform === 'linux' && !!process.env.DISPLAY && has('xdotool') && existsSync(WRITER)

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

test('apps stay off until turned on through the warning, which no page can skip', async () => {
  h = await launch()
  await addProvider()
  // A page asking for it directly gets nowhere: only the main process's dialog turns it on.
  await main((g) => g.scbCore.services.settings.set({ appControl: true }))
  expect(await main((g) => g.scbCore.services.settings.get().appControl)).toBe(false)
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  mock!.queue.push('Nothing to open.')
  await page.getByRole('textbox', { name: 'Message the assistant' }).fill('Open Writer')
  await page.getByRole('textbox', { name: 'Message the assistant' }).press('Enter')
  await expect(page.getByText('Nothing to open.')).toBeVisible()
  const offered = mock!.requests.at(-1)!.body.tools?.map((tool) => tool.function?.name) ?? []
  expect(offered).not.toContain('open_app')

  await go(h, 'sc://settings/#ai')
  const settings = await h.page('sc://settings')
  await h.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as typeof dialog.showMessageBox
  })
  await settings.getByRole('switch', { name: 'Let it use apps' }).click()
  await expect.poll(() => main((g) => g.scbCore.services.settings.get().appControl)).toBe(true)
  await expect(settings.getByText(/Very capable AI models can, rarely, try to get around limits like these/)).toBeVisible()
})

test('the assistant opens a real app, types in it, and is refused a terminal', async () => {
  test.skip(!canRun, 'Needs Linux with X11, xdotool and LibreOffice Writer')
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

  // A terminal is turned down before anyone is asked.
  mock!.toolNames.push('open_app')
  mock!.toolQueue.push([JSON.stringify({ name: 'XTerm' })])
  mock!.queue.push('I can’t use a terminal.')
  await box.fill('Open a terminal')
  await box.press('Enter')
  await expect(page.getByText('I can’t use a terminal.')).toBeVisible()
  expect(JSON.stringify(mock!.requests.at(-1)!.body.messages)).toContain('may never use XTerm')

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
