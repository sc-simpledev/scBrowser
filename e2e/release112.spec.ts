import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, serveSite, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site
let mock: AiMock | null = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const main = <T, A = undefined>(fn: (g: any, arg: A) => T, arg?: A) => h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<Awaited<T>>

test.beforeEach(async () => {
  site = await serveSite({ '/alpha': titled('Alpha page'), '/beta': titled('Beta page'), '/gamma': titled('Gamma page') })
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

/** Opens these paths in new tabs, without switching to them. */
const openTabs = (paths: string[]) => main((g, urls: string[]) => urls.map((url) => g.scbTabs.create(url, { activate: false })), paths.map((path) => site.url(path)))

test('a job of several steps shows its plan ticking off, and can carry on in Terra Code', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })

  mock!.toolNames.push('update_plan', 'update_plan')
  mock!.toolQueue.push([JSON.stringify({ steps: [{ text: 'Read the three pages', done: false }, { text: 'Write the comparison', done: false }] })])
  mock!.toolQueue.push([JSON.stringify({ steps: [{ text: 'Read the three pages', done: true }, { text: 'Write the comparison', done: true }] })])
  mock!.queue.push('Here is the comparison.')
  await box.fill('Compare these three pages')
  await box.press('Enter')
  await expect(page.getByText('Here is the comparison.')).toBeVisible()
  const plan = page.getByRole('region', { name: 'Plan' })
  await expect(plan).toContainText('2 of 2 done')
  await expect(plan.getByRole('progressbar', { name: 'Steps done' })).toHaveAttribute('aria-valuenow', '2')
  await expect(plan.getByRole('listitem')).toHaveText(['Read the three pages', 'Write the comparison'])
  // Showing a plan never asks, whatever the mode.
  await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0)
  // The plan is kept with the chat.
  const saved = () =>
    main((g) => {
      const [chat] = g.scbCore.services.chats.list()
      return chat ? (g.scbCore.services.chats.get(chat.id).turns.findLast((turn: { plan?: unknown }) => turn.plan)?.plan ?? null) : null
    })
  await expect.poll(saved).toEqual([{ text: 'Read the three pages', done: true }, { text: 'Write the comparison', done: true }])

  // Continue in Terra Code puts the task, with the plan, in its box to check before it starts.
  await page.getByRole('button', { name: 'Continue in Terra Code' }).click()
  // With no project folder yet, it waits in the box behind the folder picker, to send once one is chosen.
  await expect(page.getByRole('button', { name: 'Choose a project folder' }).first()).toBeVisible()
  const code = page.locator('textarea[aria-label="Describe a change"]')
  await expect(code).toHaveValue(/What I asked: Compare these three pages[\s\S]*- \[x\] Write the comparison[\s\S]*Here is the comparison\./)
})

test('"@" in the box picks tabs, and a whole group at once', async () => {
  h = await launch()
  await addProvider()
  const [alpha, beta] = await openTabs(['/alpha', '/beta', '/gamma'])
  await main((g, ids: number[]) => g.scbTabs.setGroup(ids, 'Reading'), [alpha, beta])
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.click()
  await box.pressSequentially('Compare ')
  await box.press('@')
  const picker = page.getByRole('dialog', { name: 'Pick tabs to research' })
  await expect(picker).toBeVisible()
  // The "@" opened the picker rather than going into the message; an address's @ stays.
  await expect(box).toHaveValue('Compare ')
  await picker.getByRole('group', { name: 'Tab groups' }).getByRole('button', { name: /Reading/ }).click()
  const picked = page.getByRole('list', { name: 'Tabs to research' })
  await expect(picked.getByRole('listitem')).toHaveCount(2)
  await expect(picked).toContainText('Alpha page')
  await expect(picked).toContainText('Beta page')
  await picker.getByRole('button', { name: 'Done' }).click()
  await box.pressSequentially('me@example.com')
  await expect(box).toHaveValue('Compare me@example.com')
  await expect(picker).toHaveCount(0)
})

test('Group by site groups sites with three or more loose tabs, without AI', async () => {
  h = await launch()
  await openTabs(['/alpha', '/beta', '/gamma'])
  await main((g) => g.scbActions.groupBySite())
  const host = new URL(site.url('/')).hostname
  await expect.poll(() => main((g) => g.scbTabs.snapshot().tabs.filter((tab: { group: string | null }) => tab.group).map((tab: { group: string }) => tab.group))).toEqual([host, host, host])
})

test('"/" jumps to the search on History, and a folded site can be forgotten from there', async () => {
  h = await launch()
  for (const [path, title] of [['/alpha', 'Alpha page'], ['/beta', 'Beta page'], ['/gamma', 'Gamma page']] as const) {
    await go(h, site.url(path))
    await expect(activeTab(h)).toContainText(title)
  }
  await go(h, 'sc://history')
  const page = await h.page('sc://history')
  // The key is sent to the page itself: the window around it may not have the system's focus here.
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null)
  await expect(page.getByRole('textbox', { name: 'Search history' })).toBeVisible()
  await expect.poll(focused).toBeNull()
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })))
  await expect.poll(focused).toBe('Search history')
  await page.getByRole('textbox', { name: 'Search history' }).blur()

  const host = new URL(site.url('/')).hostname
  await h.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as never
  })
  await page.getByRole('button', { name: `Forget ${host}…` }).click()
  await expect.poll(() => main((g) => g.scbCore.services.history.list('', 50, 0).map((entry: { url: string }) => entry.url)), { timeout: 15_000 }).toEqual([])
  await expect(page.getByRole('button', { name: `Forget ${host}…` })).toHaveCount(0, { timeout: 30_000 })
})

test('a page copies as a Markdown link', async () => {
  h = await launch()
  await go(h, site.url('/alpha'))
  await expect(activeTab(h)).toContainText('Alpha page')
  await main((g) => g.scbActions.copyMarkdownLink(g.scbTabs.active.id))
  await expect.poll(() => h.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`[Alpha page](${site.url('/alpha')})`)
})

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

test('the assistant takes photos and a thinking level, and shows its reasoning folded', async () => {
  h = await launch()
  await addProvider()
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })

  // The level is kept on this device, and goes with every message.
  await page.getByRole('button', { name: 'Thinking: Auto' }).click()
  await page.getByRole('menu', { name: 'Thinking' }).getByRole('menuitemradio', { name: /^High/ }).click()
  await expect(page.getByRole('button', { name: 'Thinking: High' })).toBeVisible()
  await expect.poll(() => main((g) => g.scbCore.services.settings.get().assistantEffort)).toBe('high')

  // Two photos from the + menu's file picker, one removed again.
  await page.locator('input[type="file"][aria-label="Photos to send"]').setInputFiles([
    { name: 'one.png', mimeType: 'image/png', buffer: PIXEL },
    { name: 'two.png', mimeType: 'image/png', buffer: PIXEL }
  ])
  const waiting = page.getByRole('list', { name: 'Photos to send' })
  await expect(waiting.getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: 'Remove photo 2' }).click()
  await expect(waiting.getByRole('listitem')).toHaveCount(1)

  mock!.thinking.push('Looking at the single pixel first.')
  mock!.queue.push('It is one white pixel.')
  // A photo alone can be sent: the question is filled in.
  await box.press('Enter')
  await expect(page.getByText('It is one white pixel.')).toBeVisible()
  await expect(waiting).toHaveCount(0)
  const sent = page.getByRole('list', { name: 'Photos sent' })
  await expect(sent.getByRole('img')).toHaveCount(1)
  await expect(page.getByRole('log', { name: 'Conversation' }).getByText('What’s in this photo?')).toBeVisible()
  // The reasoning sits folded above the reply, and opens.
  const thought = page.getByRole('region', { name: 'Reasoning' })
  await expect(thought).toContainText('Looking at the single pixel first.')
  const request = mock!.requests.at(-1)!.body
  const asked = request.messages!.at(-1)!.content as unknown as { type: string; image_url?: { url: string } }[]
  expect(asked.filter((part) => part.type === 'image_url')).toHaveLength(1)
  expect(asked.find((part) => part.type === 'image_url')!.image_url!.url).toMatch(/^data:image\/png;base64,/)

  // A follow-up still carries the photo, so it can be asked about again.
  mock!.queue.push('Still white.')
  await box.fill('And its colour?')
  await box.press('Enter')
  await expect(page.getByText('Still white.')).toBeVisible()
  expect(JSON.stringify(mock!.requests.at(-1)!.body.messages)).toContain('data:image/png;base64,')

  // Reopened, the chat keeps the reasoning and how many photos there were, not the photos.
  const chat = await main((g) => g.scbCore.services.chats.list()[0].id as string)
  await go(h, `sc://assistant/?chat=${chat}`)
  const again = await h.page(`sc://assistant/?chat=${chat}`)
  await expect(again.getByText('1 photo (not kept with the chat)')).toBeVisible()
  await expect(again.getByRole('region', { name: 'Reasoning' }).first()).toContainText('Looking at the single pixel first.')
})
