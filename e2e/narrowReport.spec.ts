import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, serveSite, setSetting, shortcut, titled, type Harness } from './app'

let h: Harness
let mock: AiMock
test.afterEach(async () => {
  await h.close()
  mock.server.closeAllConnections()
  mock.server.close()
})

const REPORT = JSON.stringify({ title: 'Three ways to cross a river', kind: 'Brief', theme: 'clean', summary: 'Beams, arches and cables.', blocks: [{ type: 'heading', level: 2, text: 'How each one works' }, { type: 'paragraph', text: 'A beam bridge carries its load in bending.' }] })

test('in a small window a report covers the side panel instead of being squeezed beside it', async () => {
  h = await launch()
  mock = await startAiMock()
  const width = (px: number) => h.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setSize(w, 820), px)
  await width(1400)
  await go(h, 'sc://ai')
  const ai = await h.page('sc://ai')
  await ai.evaluate(async (baseUrl) => {
    const providerId = await window.scbInternal.invoke('ai:save-provider', { id: null, name: 'Mock', protocol: 'openai', baseUrl, models: ['mock-model'], apiKey: 'test-key-not-real' })
    await window.scbInternal.invoke('ai:set-role', 'chat', { providerId, model: 'mock-model' })
  }, `${mock.url}/v1`)
  await setSetting(h, { saveChats: true, httpsOnly: false })
  await h.chrome.evaluate((content) => window.scb.invoke('chats:save', 'chat-report', [{ role: 'user', content: 'A report on bridges' }, { role: 'assistant', content }]), `Here it is.\n\n\`\`\`scterra-report\n${REPORT}\n\`\`\``)
  const site = await serveSite({ '/': titled('A page', '<p>words</p>') })
  await go(h, site.url('/'))
  await shortcut(h, 'A', ['control', 'shift'])
  const panel = h.chrome.getByRole('complementary', { name: 'Assistant' })
  await panel.getByRole('button', { name: 'Saved chats' }).click()
  await panel.getByRole('list', { name: 'Saved chats' }).getByRole('button', { name: /^A report on bridges/ }).click()
  await panel.getByRole('button', { name: 'Open report' }).click()
  const report = h.chrome.getByRole('region', { name: 'Report' })
  await expect(report).toBeVisible()

  // With room, side by side.
  const beside = async () => {
    const [a, b] = [(await report.boundingBox())!, (await h.chrome.locator('aside[aria-label="Assistant"]').boundingBox())!]
    return a.x + a.width <= b.x
  }
  await expect.poll(beside).toBe(true)

  // Without, over the panel and as wide, with the panel out of reach until it's closed.
  await width(760)
  await expect.poll(beside).toBe(false)
  expect((await report.boundingBox())!.width).toBeGreaterThan(290)
  await expect(report.getByRole('button', { name: 'Close report' })).toBeInViewport()
  await expect(h.chrome.locator('aside[aria-label="Assistant"]')).toHaveAttribute('inert')
  await report.getByRole('button', { name: 'Close report' }).click()
  await expect(h.chrome.locator('aside[aria-label="Assistant"]')).not.toHaveAttribute('inert')
  await panel.getByRole('button', { name: 'Open report' }).click()
  await expect(report).toBeVisible()
  await width(1400)
  await expect.poll(beside).toBe(true)
  await expect(h.chrome.locator('aside[aria-label="Assistant"]')).not.toHaveAttribute('inert')
  site.server.close()
})
