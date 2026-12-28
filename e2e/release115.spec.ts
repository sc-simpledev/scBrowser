import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, type Harness } from './app'

let h: Harness
let mock: AiMock | null = null

test.afterEach(async () => {
  await h.close().catch(() => undefined)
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

test('Esc stops a reply from anywhere on the assistant page, not only in its box, while a field’s own Esc stays its own', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })

  mock!.hang = true
  await box.fill('Keep going')
  await box.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()

  // A field with an Esc of its own keeps it: a key pressed in one stops nothing.
  await page.evaluate(() => {
    const field = document.createElement('input')
    field.id = 'own-esc'
    document.body.appendChild(field)
    field.focus()
  })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()

  // With the focus on the page itself, Esc stops the reply.
  // Left rather than taken away, as the keyboard would go back to the message box from one that's gone (keepFocus.ts).
  await page.evaluate(() => document.getElementById('own-esc')?.blur())
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible()
})
