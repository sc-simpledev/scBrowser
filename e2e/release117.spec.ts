import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, newProfile, serveSite, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site
let mock: AiMock | null = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>

test.beforeEach(async () => {
  site = await serveSite({ '/alpha': titled('Alpha page') })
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
  mock ??= await startAiMock()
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

test('Full auto comes on only through its warning, never asks, and is back on Auto after a restart', async () => {
  const profile = newProfile()
  h = await launch(profile)
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const picker = page.getByRole('button', { name: /^Permissions:/ })
  const warning = page.getByRole('alertdialog', { name: 'Turn on Full auto?' })

  // Esc and Cancel leave the mode as it was.
  await picker.click()
  await page.getByRole('menuitemradio', { name: /^Full auto/ }).click()
  await expect(warning).toBeVisible()
  await expect(warning.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(warning).toHaveCount(0)
  await expect(picker).toHaveAccessibleName('Permissions: Ask first')
  await picker.click()
  await page.getByRole('menuitemradio', { name: /^Full auto/ }).click()
  await warning.getByRole('button', { name: 'Cancel' }).click()
  await expect(picker).toHaveAccessibleName('Permissions: Ask first')

  // Agreed, it's on, said in a bar, and a step that would ask goes ahead.
  await picker.click()
  await page.getByRole('menuitemradio', { name: /^Full auto/ }).click()
  await warning.getByRole('button', { name: /I understand/ }).click()
  await expect(picker).toHaveAccessibleName('Permissions: Full auto')
  await expect(page.getByRole('status').filter({ hasText: 'Full auto is on.' })).toBeVisible()
  await expect.poll(() => main((g) => g.scbCore.services.settings.get().assistantPermission)).toBe('full')
  mock!.toolNames.push('open_tab')
  mock!.toolQueue.push([JSON.stringify({ url: site.url('/alpha') })])
  mock!.queue.push('Opened the alpha page.')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Open the alpha page')
  await box.press('Enter')
  await expect(page.getByText('Opened the alpha page.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0)

  // Back to Auto from the bar.
  await page.getByRole('button', { name: 'Back to Auto' }).click()
  await expect(picker).toHaveAccessibleName('Permissions: Auto')

  // On again, then a restart: back on Auto.
  await picker.click()
  await page.getByRole('menuitemradio', { name: /^Full auto/ }).click()
  await warning.getByRole('button', { name: /I understand/ }).click()
  await expect.poll(() => main((g) => g.scbCore.services.settings.get().assistantPermission)).toBe('full')
  await h.close()
  h = await launch(profile)
  expect(await main((g) => g.scbCore.services.settings.get().assistantPermission)).toBe('auto')
})

test('Try again with another model lists the models, marks the reply’s own, and sends with the one picked', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  mock!.queue.push('First answer.')
  await box.fill('Hello')
  await box.press('Enter')
  await expect(page.getByText('First answer.')).toBeVisible()
  mock!.queue.push('Second answer.')
  await page.getByRole('button', { name: 'Try again with another model' }).click()
  await expect(page.getByRole('menuitem', { name: /mock-model/ })).toContainText('This reply’s model')
  await page.getByRole('menuitem', { name: /mock-model/ }).click()
  await expect(page.getByText('Second answer.')).toBeVisible()
  expect(mock!.requests.at(-1)!.body.model).toBe('mock-model')

  // The box names the model that answers next. A reply names its own only when another one wrote it.
  await expect(page.getByTitle('The model that wrote this reply')).toHaveCount(0)
  await h.chrome.evaluate(() => window.scb.invoke('chats:save', 'chat-older', [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'An older answer.', model: 'older-model' }]))
  await go(h, 'sc://assistant/?chat=chat-older')
  await expect(page.getByText('An older answer.')).toBeVisible()
  await expect(page.getByTitle('The model that wrote this reply')).toHaveText('older-model')
})
