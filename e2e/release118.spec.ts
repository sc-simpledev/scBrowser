import { expect, test } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { activeTab, go, launch, serveSite, titled, type Harness, type Site } from './app'

/**
 * 1.1.8: the page agent clicks and types with real input, so pages that ignore script-made clicks
 * answer; it reaches buttons in shadow roots, presses Enter, and says what covers a button.
 */
let h: Harness
let site: Site
let mock: AiMock

test.beforeEach(async () => {
  mock = await startAiMock()
  site = await serveSite({
    // Opens only for a real press, as menus built on pointer events do; a div, found by its pointer.
    '/press': titled('Press', `
      <div id="menu" style="cursor:pointer;display:inline-block;padding:8px">Open menu</div>
      <script>menu.addEventListener('pointerdown', (e) => { if (e.isTrusted) document.title = 'Opened' })</script>`),
    '/shadow': titled('Shadow', `
      <shop-card></shop-card>
      <script>
        const root = document.querySelector('shop-card').attachShadow({ mode: 'open' })
        root.innerHTML = '<button>Add to basket</button>'
        root.querySelector('button').addEventListener('click', () => (document.title = 'Added'))
      </script>`),
    '/search': titled('Search', `
      <form id="f"><input id="q" name="q" placeholder="Search the shop"></form>
      <script>
        let trusted = false
        q.addEventListener('input', (e) => { trusted = trusted || e.isTrusted })
        f.addEventListener('submit', (e) => { e.preventDefault(); document.title = (trusted ? 'Typed ' : 'Set ') + q.value })
      </script>`),
    '/covered': titled('Covered', `
      <button id="buy" onclick="document.title='Bought'">Buy now</button>
      <div id="banner" style="position:fixed;inset:0;background:rgba(0,0,0,.3);display:flex;align-items:end;justify-content:center">
        <button onclick="banner.remove()">Accept cookies</button>
      </div>`)
  })
  h = await launch()
  await go(h, 'sc://ai')
  const page = await h.page('sc://ai')
  await page.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('custom')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mock AI')
  await page.getByRole('textbox', { name: 'Base URL' }).fill(`${mock.url}/v1`)
  await page.getByRole('button', { name: 'Add provider' }).click()
  const picker = page.getByRole('combobox', { name: 'Chat model for Mock AI' })
  await expect(page.getByText('Connected, 1 model available')).toBeVisible()
  await picker.selectOption('mock-model')
  await expect(picker).toHaveValue('mock-model')
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock.server.closeAllConnections()
  mock.server.close()
  site.server.close()
})

const panel = () => h.chrome.getByRole('complementary', { name: 'Assistant' })

async function agent(goal: string, replies: string[], approvals: number) {
  mock.queue = replies
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await panel().getByRole('button', { name: 'Act on page' }).click()
  const box = panel().getByRole('textbox', { name: 'Message the assistant' })
  await box.fill(goal)
  await box.press('Enter')
  for (let i = 0; i < approvals; i++) await panel().getByRole('alertdialog', { name: 'Approve this step' }).getByRole('button', { name: 'Allow' }).click()
}

test('a menu that opens only for a real press opens, and a div that acts as a button is found', async () => {
  await go(h, site.url('/press'))
  await expect(activeTab(h)).toContainText('Press')
  await agent('Open the menu', ['{"action":"click","ref":1,"reason":"open it"}', '{"action":"done","summary":"Opened it."}'], 1)
  await expect(panel().getByText('Opened it.')).toBeVisible()
  await expect(activeTab(h)).toContainText('Opened')
  expect(mock.requests[0]?.body.messages?.at(-1)?.content).toContain('[1] clickable "Open menu"')
})

test('a button inside a shadow root is listed and clicked', async () => {
  await go(h, site.url('/shadow'))
  await expect(activeTab(h)).toContainText('Shadow')
  await agent('Add it to my basket', ['{"action":"click","ref":1,"reason":"add"}', '{"action":"done","summary":"Added."}'], 1)
  await expect(activeTab(h)).toContainText('Added')
  expect(mock.requests[0]?.body.messages?.at(-1)?.content).toContain('[1] button "Add to basket"')
})

test('words are typed as the keyboard types them, and Enter sends the search', async () => {
  await go(h, site.url('/search'))
  await expect(activeTab(h)).toContainText('Search')
  await agent('Search for maps', ['{"action":"type","ref":1,"text":"maps","submit":true,"reason":"search"}', '{"action":"done","summary":"Searched."}'], 1)
  await expect(panel().getByText('Searched.')).toBeVisible()
  await expect(activeTab(h)).toContainText('Typed maps')
})

test('a covered button is not clicked blind: the model hears what covers it, and gets through', async () => {
  await go(h, site.url('/covered'))
  await expect(activeTab(h)).toContainText('Covered')
  await agent(
    'Buy it',
    ['{"action":"click","ref":1,"reason":"buy"}', '{"action":"click","ref":2,"reason":"close the banner"}', '{"action":"click","ref":1,"reason":"buy"}', '{"action":"done","summary":"Bought it."}'],
    3
  )
  await expect(panel().getByText('Bought it.')).toBeVisible()
  await expect(activeTab(h)).toContainText('Bought')
  const told = mock.requests.map((request) => String(request.body.messages?.at(-1)?.content ?? ''))
  expect(told.some((text) => text.includes('Something is covering it: "Accept cookies"'))).toBe(true)
})
