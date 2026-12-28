import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, type Harness } from './app'

/** A project's own model and reply style (1.2.3). */

let h: Harness
let usual: AiMock
let patient: AiMock

test.beforeEach(async () => {
  usual = await startAiMock()
  usual.model = 'usual-model'
  patient = await startAiMock()
  patient.model = 'patient-model'
  h = await launch()
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  for (const { server } of [usual, patient]) {
    server.closeAllConnections()
    server.close()
  }
})

async function addProvider(name: string, mock: AiMock) {
  const page = await h.page('sc://ai')
  const provider = page.getByRole('combobox', { name: 'Provider', exact: true })
  // Folded away once there's one already.
  const another = page.getByRole('button', { name: 'Add another provider' })
  await expect(provider.or(another).first()).toBeVisible()
  if (await another.isVisible()) await another.click()
  await provider.selectOption('custom')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
  await page.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await page.getByRole('combobox', { name: 'API format' }).selectOption('openai')
  await page.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
  await page.getByRole('button', { name: 'Add provider' }).click()
  await expect(page.getByRole('combobox', { name: `Chat model for ${name}` })).toBeVisible()
}

/** What the model was told, and by which mock. */
const asked = (mock: AiMock) => mock.requests.filter(({ body }) => body.messages)
const told = (mock: AiMock) => JSON.stringify(asked(mock).at(-1)!.body.messages![0])

test('its chats go to its model in its style, and other chats stay as they were', async () => {
  await go(h, 'sc://ai')
  await addProvider('Usual', usual)
  await addProvider('Patient', patient)
  await (await h.page('sc://ai')).getByRole('combobox', { name: 'Chat model for Usual' }).selectOption('usual-model')

  await go(h, 'sc://assistant/?view=projects')
  const page = await h.page('sc://assistant')
  await page.getByRole('button', { name: 'New project' }).first().click()
  await page.getByRole('textbox', { name: 'Project name' }).fill('Biology')
  await page.getByRole('button', { name: 'Create project' }).click()
  const answers = page.getByRole('region', { name: 'Model and style' })
  await expect(page.getByRole('heading', { name: 'Biology', level: 1 })).toBeAttached()
  // Short enough for every look's font.
  await answers.getByRole('button', { name: 'Your usual', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'patient-model' }).click()
  await expect(answers.getByRole('button', { name: 'patient-model' })).toBeVisible()
  await answers.getByRole('combobox', { name: 'Reply style in Biology' }).selectOption('explanatory')

  await page.getByRole('textbox', { name: 'Start a chat in Biology' }).fill('What is osmosis?')
  await page.getByRole('button', { name: 'Start chat' }).click()
  await expect(page.getByRole('log', { name: 'Conversation' })).toContainText('Hello there')
  expect(asked(usual)).toHaveLength(0)
  expect(told(patient)).toContain('Explain as a patient teacher would')
  // Its box says so, and a pick there is the project's too.
  await expect(page.getByRole('button', { name: 'patient-model' })).toBeVisible()
  await page.getByRole('button', { name: 'patient-model' }).click()
  await page.getByRole('menuitemradio', { name: /Your usual model/ }).click()
  await expect(page.getByRole('button', { name: 'usual-model' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Message the assistant' }).fill('And diffusion?')
  await page.getByRole('textbox', { name: 'Message the assistant' }).press('Enter')
  await expect.poll(() => asked(usual).length).toBe(1)
  // The style is still the project's.
  expect(told(usual)).toContain('Explain as a patient teacher would')

  await go(h, 'sc://newtab')
  await go(h, 'sc://assistant')
  const other = await h.page('sc://assistant')
  await other.getByRole('textbox', { name: 'Message the assistant' }).fill('Hi')
  await other.getByRole('textbox', { name: 'Message the assistant' }).press('Enter')
  await expect.poll(() => asked(usual).length).toBe(2)
  expect(told(usual)).not.toContain('Explain as a patient teacher would')
})

test('a project whose model has gone answers with the usual one', async () => {
  await go(h, 'sc://ai')
  await addProvider('Usual', usual)
  await (await h.page('sc://ai')).getByRole('combobox', { name: 'Chat model for Usual' }).selectOption('usual-model')
  const id = await h.app.evaluate(() => {
    const { projects } = (globalThis as any).scbCore
    const { id } = projects.create('Reef')
    projects.update(id, { model: { providerId: 'gone', model: 'gone-model' } })
    return id as string
  })
  await go(h, `sc://assistant/?project=${id}`)
  const page = await h.page('sc://assistant')
  await page.getByRole('textbox', { name: 'Start a chat in Reef' }).fill('Hello?')
  await page.getByRole('button', { name: 'Start chat' }).click()
  await expect(page.getByRole('log', { name: 'Conversation' })).toContainText('Hello there')
  expect(asked(usual)).toHaveLength(1)
})
