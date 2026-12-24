import { expect, test, type Locator } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { launch, type Harness } from './app'

/*
 * The assistant trying again by itself when the provider fails (1.2.2), on its page and in the side
 * panel, against a mock that turns requests down or drops the connection part-way through a reply.
 */

let h: Harness
let mock: AiMock

/** Long enough to see what it says between goes. */
const SLOW = { SCB_AI_RETRY: '1.5,1.5,1.5' }

async function start(env: Record<string, string> = {}) {
  mock = await startAiMock()
  h = await launch(undefined, [], env)
  const { url } = mock
  await h.chrome.evaluate(() => window.scb.invoke('tabs:create', 'sc://ai/'))
  const page = await h.page('sc://ai')
  await page.evaluate(async (base) => {
    const scb = (window as unknown as { scbInternal: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> } }).scbInternal
    const id = await scb.invoke('ai:save-provider', { id: null, name: 'Mock AI', protocol: 'openai', baseUrl: `${base}/v1`, models: ['mock-model'], apiKey: 'test-key-not-real' })
    await scb.invoke('ai:set-role', 'chat', { providerId: id, model: 'mock-model' })
  }, url)
}

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock.server.closeAllConnections()
  mock.server.close()
})

/** Where a chat is: its conversation, and the box to type in. */
async function surfaces(which: 'page' | 'panel'): Promise<{ log: Locator; ask: (text: string) => Promise<void> }> {
  if (which === 'panel') {
    await h.chrome.getByRole('button', { name: 'Assistant' }).click()
    const panel = h.chrome.getByRole('complementary', { name: 'Assistant' })
    const box = panel.getByRole('textbox', { name: 'Message the assistant' })
    return { log: panel, ask: async (text) => (await box.fill(text), await box.press('Enter')) }
  }
  await h.chrome.evaluate(() => window.scb.invoke('tabs:create', 'sc://assistant/'))
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  return { log: page.getByRole('log', { name: 'Conversation' }), ask: async (text) => (await box.fill(text), await box.press('Enter')) }
}

for (const which of ['page', 'panel'] as const) {
  test(`a failed reply is asked for again by itself (${which})`, async () => {
    await start(SLOW)
    const { log, ask } = await surfaces(which)
    mock.failures = [{ status: 500 }, 'break', null]
    await ask('Hi')
    await expect(log.getByRole('status').filter({ hasText: 'Mock AI had a problem. Trying again in 2 s…' })).toBeVisible()
    // The second go breaks off after a word, which stays while it waits.
    await expect(log.getByText('Hello', { exact: true })).toBeVisible()
    await expect(log.getByRole('status').filter({ hasText: /Trying again/ })).toBeVisible()
    await expect(log.getByText('Hello there', { exact: true })).toBeVisible()
    await expect(log.getByRole('status').filter({ hasText: /Trying again/ })).toHaveCount(0)
    await expect(log.getByRole('alert')).toHaveCount(0)
    expect(mock.requests).toHaveLength(3)
    // Word for word the same question each time.
    expect(new Set(mock.requests.map(({ body }) => JSON.stringify(body.messages))).size).toBe(1)
  })
}

for (const which of ['page', 'panel'] as const) {
  test(`one that goes on failing says so, with a button for another go (${which})`, async () => {
    await start()
    const { log, ask } = await surfaces(which)
    mock.status = 500
    await ask('Hi')
    await expect(log.getByRole('alert')).toContainText('Mock AI had a problem')
    expect(mock.requests).toHaveLength(4)
    mock.status = 200
    await log.getByRole('alert').getByRole('button', { name: 'Try again' }).click()
    await expect(log.getByText('Hello there', { exact: true })).toBeVisible()
    await expect(log.getByRole('alert')).toHaveCount(0)
    // An API key that's turned down is only tried once.
    mock.requests.length = 0
    mock.status = 401
    await ask('Again')
    await expect(log.getByRole('alert')).toContainText('rejected the API key')
    expect(mock.requests).toHaveLength(1)
  })
}

test('Stop ends the wait, and the chat is ready for the next message', async () => {
  await start({ SCB_AI_RETRY: '30' })
  const { log, ask } = await surfaces('page')
  mock.failures = [{ status: 503 }]
  await ask('Hi')
  await expect(log.getByRole('status').filter({ hasText: 'Trying again in 30 s' })).toBeVisible()
  const page = await h.page('sc://assistant')
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0)
  await ask('Second')
  await expect(log.getByText('Hello there', { exact: true })).toBeVisible()
  expect(mock.requests).toHaveLength(2)
})
