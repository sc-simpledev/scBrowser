import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { DEFAULT_LOOK, LOOK_CHOICES, LOOK_PRESETS, type Look, type LookChoiceKey } from '../packages/shared/src/design'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, omnibox, serveSite, setSetting, shortcut, titled, type Harness, type Site } from './app'

/**
 * Pictures of the main screens in every ready-made look and in each choice alone, light and dark, to look
 * through after changing anything that's drawn. Only run by hand:
 * SCB_LOOKS_OUT=<folder> e2e/hidden.sh e2e/looks-capture.spec.ts
 * SCB_LOOKS_PAGES=newtab,design narrows it to some screens, and Playwright's -g to some looks.
 */
test.skip(!process.env.SCB_LOOKS_OUT, 'Run by hand with SCB_LOOKS_OUT=<folder>')
const OUT = process.env.SCB_LOOKS_OUT ?? join(tmpdir(), 'scb-looks')
if (process.env.SCB_LOOKS_OUT) mkdirSync(OUT, { recursive: true })
const ONLY = process.env.SCB_LOOKS_PAGES?.split(',') ?? null

// One thing not found shouldn't hold up the rest for long.
test.use({ actionTimeout: 6000 })

let h: Harness
let site: Site | null = null
let mock: AiMock | null = null
test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  site?.server.close()
  mock?.server.closeAllConnections()
  mock?.server.close()
  site = mock = null
})

const LOOKS: { name: string; look: Look }[] = [
  ...LOOK_PRESETS.map(({ id, look }) => ({ name: id, look })),
  ...(Object.keys(LOOK_CHOICES) as LookChoiceKey[]).flatMap((key) => LOOK_CHOICES[key].slice(1).map(({ id }) => ({ name: `${key}-${id}`, look: { ...DEFAULT_LOOK, [key]: id } as Look }))),
  { name: 'tint-own', look: { ...DEFAULT_LOOK, ownAccent: '#c026d3', accentTint: true } }
]

const REPLY = 'Here is a **short** answer, with a [link](https://example.com) in it.\n\n## Two things\n\n- One point, which goes on for long enough to wrap onto a second line in the side panel\n- Another point\n\n| Day | Walks |\n|---|---|\n| Monday | 3 |\n| Tuesday | 5 |\n\n```js\nconst answer = 42\n```\n\nAnd a closing line.'
const BRIEF = '## What happened\n\nThe tide came in early, and **three harbours** closed before lunch. Boats that had left at dawn waited outside until the evening.\n\n## Why it matters\n\nFerries carry most of the island’s food, so shops were short by Tuesday.\n\n- Two ferries ran at night\n- One was turned back\n\n## What’s next\n\nThe harbour master expects the same again on Friday, and has asked boats to leave an hour earlier.'

async function picture(name: string, page: Page) {
  // Drawn, and not only loaded: each page's own code comes after the frame it goes in.
  await page.locator('h1, main button, #newtab-search, [role="tab"]').first().waitFor()
  await page.waitForTimeout(350)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
}

for (const { name, look } of LOOKS)
  test(name, async () => {
    test.setTimeout(180_000)
    h = await launch()
    mock = await startAiMock()
    site = await serveSite({ '/one': titled('Morning news'), '/two': titled('Getting started'), '/three': titled('Lemon chicken') })
    await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1360, 860))
    const wants = (screen: string) => !ONLY || ONLY.includes(screen)

    if (wants('assistant') || wants('panel')) {
      await go(h, 'sc://ai')
      const ai = await h.page('sc://ai')
      await ai.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
      await ai.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
      await ai.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
      await ai.getByRole('combobox', { name: 'API format' }).selectOption('openai')
      await ai.getByRole('textbox', { name: 'API key' }).fill('test-key-not-real-12345')
      await ai.getByRole('button', { name: 'Add provider' }).click()
      await expect(ai.getByText('Connected, 1 model available')).toBeVisible()
      await ai.getByRole('combobox', { name: 'Chat model for Mock AI' }).selectOption('mock-model')
    }
    await h.app.evaluate((_, text) => {
      const { kv } = (globalThis as unknown as { scbCore: { services: { kv: { set(key: string, value: unknown): void } } } }).scbCore.services
      const issue = { scheduleId: 'gone', topic: 'Harbours', length: 'medium', text, sources: [{ n: 1, title: 'Harbour notices', url: 'https://example.com/harbour' }], unseen: false }
      kv.set('briefs:issues', [{ ...issue, id: 'one', title: 'Harbours this week', createdAt: Date.now() }, { ...issue, id: 'two', title: 'Harbours last week', createdAt: Date.now() - 7 * 86_400_000 }])
    }, BRIEF)
    for (const [path, title] of [['/one', 'Morning news'], ['/two', 'Getting started'], ['/three', 'Lemon chicken']] as const) {
      await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url(path))
      await h.chrome.waitForTimeout(250)
      await h.chrome.evaluate(([url, t]) => window.scb.invoke('bookmarks:toggle', url!, t!), [site.url(path), title])
    }
    await setSetting(h, { ...look, newTab: { widgets: [{ id: 'logo', size: 'full' }, { id: 'search', size: 'full' }, { id: 'ai', size: 'full' }, { id: 'shortcuts', size: 'full' }, { id: 'notes', size: 'half' }, { id: 'calendar', size: 'half' }, { id: 'reading', size: 'half' }, { id: 'focus', size: 'half' }] } })

    for (const theme of ['light', 'dark'] as const) {
      await setSetting(h, { theme })
      if (wants('chrome')) {
        await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url('/one'))
        await picture(`${name}-chrome-${theme}`, h.chrome)
      }
      for (const screen of ['newtab', 'design', 'settings', 'bookmarks', 'passwords', 'focus'])
        if (wants(screen)) {
          await go(h, `sc://${screen}`)
          await picture(`${name}-${screen}-${theme}`, await h.page(`sc://${screen}`))
        }
      if (wants('assistant')) {
        mock.queue.push(REPLY)
        await go(h, 'sc://assistant')
        const chat = await h.page('sc://assistant')
        const box = chat.getByRole('textbox', { name: 'Message the assistant' })
        await box.fill('Tell me something short, and put a table in it')
        await box.press('Enter')
        await chat.getByText('And a closing line.').waitFor()
        await picture(`${name}-assistant-${theme}`, chat)
      }
      if (wants('panel')) {
        await go(h, site.url('/two'))
        await h.chrome.waitForTimeout(300)
        mock.queue.push(REPLY)
        await shortcut(h, 'A', ['control', 'shift'])
        const box = h.chrome.getByRole('textbox', { name: 'Message the assistant' })
        await box.fill('Tell me something short, and put a table in it')
        await box.press('Enter')
        await h.chrome.getByText('And a closing line.').last().waitFor()
        await picture(`${name}-panel-${theme}`, h.chrome)
        await shortcut(h, 'A', ['control', 'shift'])
      }
      if (wants('popups')) {
        await go(h, site.url('/two'))
        const overlay = await h.overlay()
        const popup = async (called: string, open: () => Promise<unknown>) => {
          await open()
          await overlay.waitForTimeout(450)
          await overlay.screenshot({ path: join(OUT, `${name}-popup-${called}-${theme}.png`) })
          await overlay.keyboard.press('Escape')
          await h.chrome.keyboard.press('Escape')
          await overlay.waitForTimeout(250)
        }
        await popup('palette', () => shortcut(h, 'k'))
        await popup('tabs', () => shortcut(h, 'E', ['control', 'shift']))
        await popup('more', () => h.chrome.getByRole('button', { name: 'Menu', exact: true }).click())
        await popup('site', () => h.chrome.getByRole('button', { name: 'Site controls' }).click())
        await popup('bookmark', () => shortcut(h, 'd'))
        await popup('suggestions', async () => {
          await omnibox(h).click()
          await omnibox(h).fill('news')
        })
        await popup('places', () => h.chrome.getByRole('button', { name: /Search with something else/ }).click())
        await omnibox(h).press('Escape')
        await omnibox(h).press('Escape')
      }
      if (wants('briefs')) {
        await go(h, 'sc://briefs')
        const page = await h.page('sc://briefs')
        await page.getByRole('heading', { level: 1 }).waitFor()
        await picture(`${name}-briefs-${theme}`, page)
        const issue = page.getByRole('listitem').getByRole('button', { name: /Harbours this week/ }).first()
        if (await issue.count()) {
          await issue.click()
          await picture(`${name}-brief-${theme}`, page)
        }
      }
    }
  })
