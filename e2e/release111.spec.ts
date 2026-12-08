import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, serveSite, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site
let mock: AiMock | null = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>

test.beforeEach(async () => {
  site = await serveSite({ '/alpha': titled('Alpha page'), '/beta': titled('Beta page') })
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

const hasTab = (path: string) => main((g, wanted: string) => g.scbTabs.snapshot().tabs.some((tab: { url: string }) => tab.url.endsWith(wanted)), path)

test('the chat asks before opening a tab in Ask first, and opens one by itself in Auto-edit', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  const picker = page.getByRole('button', { name: /^Permissions:/ })
  await expect(picker).toHaveAccessibleName('Permissions: Ask first')

  mock!.toolNames.push('open_tab')
  mock!.toolQueue.push([JSON.stringify({ url: site.url('/alpha') })])
  mock!.queue.push('Opened the alpha page.')
  await box.fill('Open the alpha page')
  await box.press('Enter')
  // It's offered the browser's tools, and asks first.
  await page.getByRole('button', { name: 'Allow' }).click()
  await expect(page.getByText('Opened the alpha page.')).toBeVisible()
  expect(mock!.requests[0]!.body.tools?.some((tool) => tool.function?.name === 'open_tab')).toBe(true)
  await expect.poll(() => hasTab('/alpha')).toBe(true)

  // Auto-edit opens and arranges without asking, and is kept for the next chat.
  await picker.click()
  await page.getByRole('menuitemradio', { name: /^Auto-edit/ }).click()
  await expect(picker).toHaveAccessibleName('Permissions: Auto-edit')
  await expect.poll(() => main((g) => g.scbCore.services.settings.get().assistantPermission)).toBe('edits')
  mock!.toolNames.push('open_tab')
  mock!.toolQueue.push([JSON.stringify({ url: site.url('/beta') })])
  mock!.queue.push('Opened the beta page.')
  await box.fill('Now the beta page')
  await box.press('Enter')
  await expect(page.getByText('Opened the beta page.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0)
  await expect.poll(() => hasTab('/beta')).toBe(true)
})

test('a brief changes when its chat is asked to, and Undo puts it back', async () => {
  h = await launch()
  await addProvider()
  await main((g) => {
    const now = Date.now()
    const kv = g.scbCore.briefs.deps.kv
    const sources = [{ n: 1, url: 'https://news.example/a', title: 'A story', tabId: null, kind: 'page' }]
    kv.set('briefs:issues', [{ id: 'i1', scheduleId: 's1', title: 'Latest AI news', topic: 't', length: 'short', createdAt: now, text: '- The chip export rules changed [1].\n- A second, longer point about it [1].', sources, unseen: true }])
    kv.set('briefs:schedules', [{ id: 's1', title: 'Latest AI news', topic: 'the latest AI news', time: '08:00', frequency: 'daily', weekday: 1, length: 'short', paused: false, createdAt: now, nextRunAt: now + 3600_000, lastRunAt: now, error: null }])
  })
  await go(h, 'sc://briefs')
  const page = await h.page('sc://briefs')
  // Unread, it opens by itself, on its own screen.
  const brief = page.getByRole('article', { name: 'Latest AI news' })
  await expect(brief).toContainText('A second, longer point')
  const chat = page.getByRole('complementary', { name: 'Ask about this brief' })
  mock!.queue.push('Made it shorter.\n<revised-brief>\n- The chip rules changed [1].\n</revised-brief>')
  await chat.getByRole('button', { name: /^Make it shorter/ }).click()
  await expect(chat).toContainText('Made it shorter.')
  await expect(brief).not.toContainText('A second, longer point')
  await expect(brief).toContainText('The chip rules changed')
  await brief.getByRole('button', { name: 'Undo' }).click()
  await expect(brief).toContainText('A second, longer point')
  await expect(brief.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})
