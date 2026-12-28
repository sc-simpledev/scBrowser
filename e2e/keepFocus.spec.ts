import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, type Harness } from './app'

/** The keyboard on scTerra's own pages, when a key takes away what had it (internal/keepFocus.ts), and when nothing of the sort happened. */
let h: Harness
let mock: AiMock | null = null
test.beforeEach(async () => {
  h = await launch()
})
test.afterEach(async () => {
  await h.close().catch(() => undefined)
  mock?.server.closeAllConnections()
  mock?.server.close()
  mock = null
})

const bookmarks = async (names: string[]): Promise<Page> => {
  await h.app.evaluate((_electron, titles) => {
    const { bookmarks } = (globalThis as unknown as { scbCore: { services: { bookmarks: { importMany(items: { url: string; title: string }[]): void } } } }).scbCore.services
    bookmarks.importMany(titles.map((title) => ({ title, url: `https://${title.toLowerCase()}.example/` })))
  }, names)
  await go(h, 'sc://bookmarks')
  const page = await h.page('sc://bookmarks')
  await page.getByRole('link', { name: names[0] }).waitFor()
  return page
}
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement
    return !at || at === document.body ? 'nothing' : `${at.tagName.toLowerCase()} ${(at.getAttribute('aria-label') ?? at.textContent ?? '').trim()}`
  })
/** Goes there as a person would, by Tab, and not all at once as `focus()` does. */
async function tabTo(page: Page, name: string, row: string) {
  await page.getByRole('link', { name: row, exact: true }).focus()
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('Tab')
    if ((await focused(page)) === `button ${name}`) return
  }
  throw new Error(`Tab didn't get to ${name}`)
}

test('a row deleted by the keyboard gives it to the next one, and a key still held down deletes no more', async () => {
  const page = await bookmarks(['Ash', 'Birch', 'Cedar', 'Date'])
  await tabTo(page, 'Delete bookmark', 'Birch')
  await page.keyboard.down('Enter')
  await expect(page.getByRole('link', { name: 'Birch' })).toHaveCount(0)
  await expect.poll(() => focused(page)).toMatch(/^li .*Cedar/)
  // Auto-repeat, as from a finger left on the key.
  for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await expect(page.getByRole('link', { name: 'Cedar' })).toBeVisible()
  // The ring is scTerra's own, and Tab goes on from there.
  expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe('solid')
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('a Cedar')
  // The last one gone, it's the row before.
  await tabTo(page, 'Delete bookmark', 'Date')
  await page.keyboard.press('Enter')
  await expect.poll(() => focused(page)).toMatch(/^li .*Cedar/)
})

test('a form that closes gives it back to its button, and one sent empties its box and stays there', async () => {
  const page = await bookmarks(['Ash'])
  const add = page.getByRole('button', { name: 'New folder' })
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'New folder name' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'New folder name' })).toHaveCount(0)
  await expect(add).toBeFocused()

  await go(h, 'sc://blocker')
  const blocker = await h.page('sc://blocker')
  const box = blocker.getByRole('textbox', { name: 'Site to block' })
  await box.click()
  await box.fill('one.example')
  await blocker.keyboard.press('Tab')
  await blocker.keyboard.press('Enter')
  await expect(blocker.getByText('one.example')).toBeVisible()
  await expect(box).toBeFocused()
})

test('it goes nowhere by itself: not after the mouse, nor for a list that refreshes on its own, nor from a menu', async () => {
  const page = await bookmarks(['Ash', 'Birch', 'Cedar'])
  // By the mouse there's nothing to keep.
  await page.getByRole('link', { name: 'Ash' }).hover()
  await page.getByRole('button', { name: 'Delete bookmark' }).first().click()
  await expect(page.getByRole('link', { name: 'Ash' })).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(await focused(page)).toBe('nothing')
  // A menu gives it back to its own button.
  const more = page.getByRole('button', { name: 'More bookmark actions' })
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Bookmark tools' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  // A row with the keyboard on it goes long after any key: nobody is moved, and nothing scrolls.
  await page.getByRole('link', { name: 'Birch' }).focus()
  await page.waitForTimeout(3300)
  await page.evaluate(() => document.activeElement!.closest('li')!.remove())
  await page.waitForTimeout(300)
  expect(await focused(page)).toBe('nothing')
})

test('it costs a reply being written nothing, and leaves the message box alone', async () => {
  mock = await startAiMock()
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
  // Counts what every watcher of the whole page is told, from before the page's own code runs.
  await ai.addInitScript(() => {
    const counted = window as unknown as { told: number }
    counted.told = 0
    const Real = window.MutationObserver
    window.MutationObserver = class extends Real {
      private whole = false
      constructor(tell: MutationCallback) {
        super((records, observer) => {
          if (this.whole) counted.told++
          tell(records, observer)
        })
      }
      override observe(target: Node, options?: MutationObserverInit) {
        this.whole ||= target === document.body && !!options?.subtree
        super.observe(target, options)
      }
    }
  })
  mock.reply = Array.from({ length: 60 }, (_, index) => `Line ${index} of a long reply, with **bold** words in it.\n\n`)
  mock.pace = () => new Promise((resolve) => setTimeout(resolve, 90))
  await go(h, 'sc://assistant')
  const page = await h.page('sc://assistant')
  const box = page.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('Tell me something long')
  await box.press('Enter')
  await expect(box).toBeFocused()
  // Past the moment after a key: from here nothing is watched while the rest of it arrives.
  await expect(page.getByText('Line 40 of a long reply')).toBeVisible()
  await page.evaluate(() => void ((window as unknown as { told: number }).told = 0))
  await expect(page.getByText('Line 59 of a long reply')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { told: number }).told)).toBe(0)
  await expect(box).toBeFocused()
})
