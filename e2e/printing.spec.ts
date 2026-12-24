import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { go, launch, type Harness, type Site } from './app'
import { A4, LETTER, pdfPages, servePdfs } from './pdfs'

/*
 * What reaches the printer from the PDF viewer. No printer is needed: Electron's own print calls are
 * watched instead. SCB_E2E_PRINTER=<a CUPS queue on this computer> also prints for real, and reads
 * the job back from the spool (so as root, with cups and poppler-utils installed).
 */

let h: Harness
let site: Site

const EIGHT = Array.from({ length: 8 }, (_, i) => ({ text: `Page number ${i + 1}`, size: i === 3 ? ([842, 595] as [number, number]) : i === 5 ? LETTER : A4 }))

test.beforeEach(async () => {
  site = await servePdfs({
    '/doc.pdf': pdfPages(EIGHT),
    '/slides.pdf': pdfPages([1, 2, 3].map((n) => ({ text: `Slide ${n}`, size: [842, 595] as [number, number] })))
  })
  h = await launch()
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.close()
})

interface Printed {
  url: string
  title: string
  pages: number
  options: Electron.WebContentsPrintOptions
}

/** Gives the browser one made-up printer, and writes down what it's asked to print. */
const pretendPrinter = () =>
  h.app.evaluate(({ app, webContents }) => {
    const printed: unknown[] = []
    ;(globalThis as unknown as { printed: unknown[] }).printed = printed
    const watch = (contents: Electron.WebContents) => {
      contents.getPrintersAsync = async () => [{ name: 'office', displayName: 'Office printer', description: '', options: {} }] as never
      contents.print = ((options: Electron.WebContentsPrintOptions, done?: (ok: boolean, why: string) => void) => {
        const viewer = contents.mainFrame.framesInSubtree.find(({ url }) => url.startsWith('chrome-extension:'))
        void Promise.resolve(viewer?.executeJavaScript('document.querySelector("pdf-viewer").docLength_')).then((pages) => {
          printed.push({ url: contents.getURL(), title: contents.getTitle(), pages, options })
          done?.(true, '')
        })
      }) as never
    }
    webContents.getAllWebContents().forEach(watch)
    app.on('web-contents-created', (_event, contents) => watch(contents))
  })

const printed = () => h.app.evaluate(() => (globalThis as unknown as { printed: unknown[] }).printed) as Promise<Printed[]>

async function openPrintBox(path: string): Promise<Page> {
  await go(h, site.url(path))
  const page = await h.page('sc://pdf')
  await expect(page.getByRole('button', { name: 'Print' })).toBeEnabled()
  await page.getByRole('button', { name: 'Print' }).click()
  return page
}

const boxOf = (page: Page) => page.getByRole('dialog', { name: 'Print' })

test('only the chosen pages are printed, from the PDF itself, and the viewer stays as it was', async () => {
  await pretendPrinter()
  const page = await openPrintBox('/doc.pdf')
  const box = boxOf(page)
  const zoom = page.getByLabel('Zoom', { exact: true })
  const before = await zoom.textContent()
  await page.evaluate(() => {
    const label = document.querySelector('[aria-label="Zoom"]')!
    const seen: (string | null)[] = []
    ;(window as unknown as { seen: unknown[] }).seen = seen
    new MutationObserver(() => seen.push(label.textContent)).observe(label, { childList: true, subtree: true, characterData: true })
  })
  await box.getByRole('radio', { name: 'Custom' }).click()
  await box.getByRole('textbox', { name: 'Page range' }).fill('2-3, 6')
  await expect(box.getByRole('figure')).toHaveCount(3)
  await expect(box).toContainText('3 sheets of paper')
  await box.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(box).toHaveCount(0)
  const [job, ...others] = await printed()
  expect(others).toEqual([])
  expect(job).toMatchObject({ pages: 3, title: 'doc.pdf', options: { silent: true, deviceName: 'office', copies: 1, color: true, duplexMode: 'simplex' } })
  // It's a document of its own, never the viewer's page.
  expect(job!.url).toMatch(/^https:\/\/print\.invalid\/[0-9a-f-]+\/doc\.pdf$/)
  expect(await zoom.textContent()).toBe(before)
  expect(await page.evaluate(() => (window as unknown as { seen: unknown[] }).seen)).toEqual([])
  // The hidden window it was printed from goes away.
  await expect.poll(() => h.app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((contents) => contents.getURL().includes('print.invalid')).length)).toBe(0)
})

test('both sides asks which edge to flip on, and starts with the one that turns like a book', async () => {
  await pretendPrinter()
  let page = await openPrintBox('/doc.pdf')
  let box = boxOf(page)
  const edges = () => box.getByRole('radiogroup', { name: 'Flip on' })
  await expect(edges()).toHaveCount(0)
  await box.getByRole('switch', { name: 'Print on both sides' }).click()
  await expect(edges().getByRole('radio', { name: 'Long edge' })).toHaveAttribute('aria-checked', 'true')
  await expect(box).toContainText('Pages turn like a book.')
  await expect(box).toContainText('4 sheets of paper')
  await edges().getByRole('radio', { name: 'Short edge' }).click()
  await expect(box).toContainText('Pages turn up, like a notepad.')
  await box.getByRole('spinbutton', { name: 'Copies' }).fill('2')
  await box.getByRole('radio', { name: 'Black and white' }).click()
  await box.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(box).toHaveCount(0)
  expect((await printed())[0]).toMatchObject({ pages: 8, options: { duplexMode: 'shortEdge', copies: 2, color: false } })

  // Pages wider than tall turn like a book on the short edge.
  page = await openPrintBox('/slides.pdf')
  box = boxOf(page)
  await box.getByRole('switch', { name: 'Print on both sides' }).click()
  await expect(edges().getByRole('radio', { name: 'Short edge' })).toHaveAttribute('aria-checked', 'true')
  await expect(box).toContainText('Pages turn like a book.')
  await box.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(box).toHaveCount(0)
  expect((await printed())[1]).toMatchObject({ pages: 3, options: { duplexMode: 'shortEdge' } })
})

test('the system print dialog gets the PDF too, with the pages already chosen', async () => {
  await pretendPrinter()
  const page = await openPrintBox('/doc.pdf')
  const box = boxOf(page)
  await box.getByRole('radio', { name: 'Custom' }).click()
  await box.getByRole('textbox', { name: 'Page range' }).fill('8')
  await box.getByRole('button', { name: 'Use the system print dialog…' }).click()
  await expect(box).toHaveCount(0)
  expect((await printed())[0]).toMatchObject({ pages: 1, options: { silent: false } })
})

test('saving some pages keeps them as they are, with their text', async () => {
  const page = await openPrintBox('/doc.pdf')
  const box = boxOf(page)
  const out = join(mkdtempSync(join(tmpdir(), 'scb-print-')), 'chosen.pdf')
  await h.app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as typeof dialog.showSaveDialog
  }, out)
  await box.getByRole('radio', { name: 'Custom' }).click()
  await box.getByRole('textbox', { name: 'Page range' }).fill('3-4')
  await box.getByRole('combobox', { name: 'Destination' }).selectOption('pdf')
  await box.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(box).toHaveCount(0)
  await go(h, `file://${out}`)
  const saved = await h.page('chosen.pdf')
  await expect(saved.getByRole('toolbar', { name: 'PDF' })).toContainText('of 2')
  await expect(saved.locator('[data-page="1"] .textLayer')).toContainText('Page number 3')
})

test('a real printer gets the chosen pages, at their own size', async () => {
  const queue = process.env.SCB_E2E_PRINTER
  test.skip(!queue, 'Needs a printer')
  const jobs = () => execFileSync('sh', ['-c', 'ls /var/spool/cups/d* 2>/dev/null || true'], { encoding: 'utf8' }).split('\n').filter(Boolean)
  const before = jobs()
  const page = await openPrintBox('/doc.pdf')
  const box = boxOf(page)
  await box.getByRole('radio', { name: 'Custom' }).click()
  await box.getByRole('textbox', { name: 'Page range' }).fill('3-4')
  await box.getByRole('combobox', { name: 'Destination' }).selectOption(queue!)
  await box.getByRole('switch', { name: 'Print on both sides' }).click()
  await box.getByRole('button', { name: 'Print', exact: true }).click()
  await expect(box).toHaveCount(0, { timeout: 15_000 })
  await expect.poll(() => jobs().length).toBe(before.length + 1)
  const copy = join(mkdtempSync(join(tmpdir(), 'scb-print-')), 'job.pdf')
  writeFileSync(copy, readFileSync(jobs().find((job) => !before.includes(job))!))
  const info = execFileSync('pdfinfo', ['-l', '9', copy], { encoding: 'utf8' })
  expect(info).toMatch(/Pages:\s+2\n/)
  expect(info).toMatch(/Page\s+1 size:\s+595 x 842/)
  expect(info).toMatch(/Page\s+2 size:\s+842 x 595/)
  expect(execFileSync('pdftotext', [copy, '-'], { encoding: 'utf8' })).toMatch(/Page number 3[\s\S]+Page number 4/)
})
