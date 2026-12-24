import { mkdirSync, mkdtempSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { startAiMock, type AiMock } from './aiMock'
import { go, launch, omnibox, setSetting, shortcut, type Harness } from './app'

let h: Harness
let server: Server | undefined
let mock: AiMock | undefined
test.afterEach(async () => {
  await h?.close().catch(() => undefined)
  server?.close()
  server = undefined
  mock?.server.closeAllConnections()
  mock?.server.close()
  mock = undefined
})

/** A PDF of these pages, each its size, what it draws and what that uses. */
function pdf(pages: { width: number; height: number; draw: string; uses?: string; has?: string }[], more: string[] = []): Buffer {
  const first = 4 + more.length
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...more,
    ...pages.flatMap(({ width, height, draw, uses, has }, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${first + i * 2 + 1} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${uses ?? ''} >> ${has ?? ''} >>`,
      `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`
    ])
  ]
  let text = '%PDF-1.5\n'
  const offsets = objects.map((body, i) => {
    const offset = text.length
    text += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const table = text.length
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(text, 'latin1')
}

const words = (text: string, x: number, y: number, size = 24) => `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`

/** Serves what `answer` gives for each request, as a PDF unless it says otherwise. */
async function serve(answer: (request: IncomingMessage) => { body: Buffer | string; type?: string; status?: number }): Promise<string> {
  server = createServer((request, response) => {
    const { body, type = 'application/pdf', status = 200 } = answer(request)
    response.writeHead(status, { 'content-type': type }).end(body)
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const sheet = (page: Page, number: number) => page.locator(`[data-page="${number}"]`)

/** The page at the top of the view and how far down it that is, to a tenth. */
const topPlace = (page: Page) =>
  page.evaluate(() => {
    const { top } = document.querySelector('[data-testid="pdf-pages"]')!.getBoundingClientRect()
    const first = [...document.querySelectorAll<HTMLElement>('[data-page]')].find((element) => element.getBoundingClientRect().bottom > top + 1)!
    const box = first.getBoundingClientRect()
    return `${first.dataset.page} ${Math.abs((top - box.top) / box.height).toFixed(1)}`
  })

/** How far the words over a page are from the ink they stand for, in pixels, at their left, right and foot. */
const wordsOffInk = (page: Page, number: number) =>
  sheet(page, number).evaluate((holder) => {
    const canvas = holder.querySelector('canvas')!
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    const edges = { left: Infinity, right: 0, top: Infinity, bottom: 0 }
    for (let y = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++)
        if (data[(y * canvas.width + x) * 4]! < 128 && data[(y * canvas.width + x) * 4 + 3]! > 128)
          Object.assign(edges, { left: Math.min(edges.left, x), right: Math.max(edges.right, x), top: Math.min(edges.top, y), bottom: Math.max(edges.bottom, y) })
    const box = holder.getBoundingClientRect()
    const by = box.width / canvas.width
    const text = holder.querySelector('.textLayer span')!.getBoundingClientRect()
    return Math.max(...[text.left - box.left - edges.left * by, text.right - box.left - edges.right * by, text.top - box.top - edges.top * by, text.bottom - box.top - edges.bottom * by].map(Math.abs))
  })

test('each page of a PDF keeps its own shape, with its words over the ones drawn', async () => {
  const address = await serve(() => ({
    body: pdf([
      { width: 600, height: 800, draw: words('Upright page', 60, 700) },
      { width: 1200, height: 400, draw: words('Sideways page', 60, 300) },
      { width: 300, height: 300, draw: words('Small page', 60, 200) }
    ])
  }))
  h = await launch()
  await go(h, `${address}/mixed.pdf`)
  const page = await h.page('sc://pdf')
  const shape = async (number: number) => {
    const box = (await sheet(page, number).boundingBox())!
    return (box.width / box.height).toFixed(2)
  }
  await expect.poll(async () => [await shape(1), await shape(2), await shape(3)]).toEqual(['0.75', '3.00', '1.00'])
  const near = async (number: number) => {
    await sheet(page, number).scrollIntoViewIfNeeded()
    await expect(sheet(page, number).locator('.textLayer span').first()).toBeAttached()
    await expect.poll(() => wordsOffInk(page, number)).toBeLessThan(16)
  }
  await near(1)
  await near(2)
  // Turned and closer, too.
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await near(1)
  await page.getByRole('button', { name: 'Rotate' }).click()
  await near(1)
  await expect.poll(async () => [await shape(1), await shape(2)]).toEqual(['1.33', '0.33'])
})

test('a long PDF can be searched to its end, keeps its place as it zooms, and lets go of pages left behind', async () => {
  const pages = Array.from({ length: 60 }, (_, i) => ({ width: 600, height: 800, draw: words(i === 49 ? 'The needle is here' : `Page ${i + 1}`, 60, 100) }))
  const address = await serve(() => ({ body: pdf(pages) }))
  h = await launch()
  await go(h, `${address}/long.pdf`)
  const page = await h.page('sc://pdf')
  await expect(sheet(page, 60)).toBeAttached()

  // Nothing has been scrolled yet, so page 50 has never been on the screen.
  const found = () =>
    h.app.evaluate(() => {
      const { scbTabs } = globalThis as never as { scbTabs: { active: { id: number }; contentsFor(id: number): Electron.WebContents; find(text: string, options: object): void } }
      return new Promise<number>((done) => {
        scbTabs.contentsFor(scbTabs.active.id).once('found-in-page', (_event, result) => done(result.matches))
        scbTabs.find('needle', { forward: true, findNext: false })
      })
    })
  await expect.poll(found).toBe(1)
  await expect.poll(() => topPlace(page)).toMatch(/^50 /)

  await page.getByRole('textbox', { name: 'Page number' }).fill('30')
  await page.getByRole('textbox', { name: 'Page number' }).press('Enter')
  await expect.poll(() => topPlace(page)).toBe('30 0.0')
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.waitForTimeout(300)
  expect(await topPlace(page)).toBe('30 0.0')
  // Ctrl + zooms the pages, and Ctrl 0 goes back to the window's width.
  const width = async () => Math.round((await sheet(page, 1).boundingBox())!.width)
  const zoomed = await width()
  const zoom = (step: 1 | 0) =>
    h.app.evaluate((_, step) => {
      const { scbTabs } = globalThis as never as { scbTabs: { active: { id: number }; zoomBy(id: number, step: number): void; setZoom(id: number, factor: number): void } }
      if (step) scbTabs.zoomBy(scbTabs.active.id, step)
      else scbTabs.setZoom(scbTabs.active.id, 1)
    }, step)
  await zoom(1)
  await expect.poll(width).toBeGreaterThan(zoomed * 1.1)
  await zoom(0)
  await expect(page.getByRole('button', { name: 'Fit to width' })).toHaveAttribute('aria-pressed', 'true')
  // From the window's width, where a scrollbar comes in as it grows.
  const fitted = await width()
  await zoom(1)
  await expect.poll(width).toBeGreaterThan(fitted * 1.1)
  await page.waitForTimeout(300)
  expect(await width()).toBeGreaterThan(fitted * 1.1)

  for (let number = 30; number <= 60; number += 3) await sheet(page, number).evaluate((element) => (element.scrollIntoView(), new Promise((done) => setTimeout(done, 60))))
  await expect.poll(() => page.locator('[data-page] canvas').evaluateAll((all) => all.filter((canvas) => (canvas as HTMLCanvasElement).width > 300).length)).toBeLessThan(12)
})

test('the keys that scroll work as soon as a PDF opens, and a link to one of its pages goes there', async () => {
  const document = pdf(Array.from({ length: 12 }, (_, i) => ({ width: 600, height: 800, draw: words(`Page ${i + 1}`, 60, 700) })))
  const address = await serve(({ url }) => (url === '/' ? { body: '<title>Links</title><a href="/guide.pdf#page=7">Page 7</a>', type: 'text/html' } : { body: document }))
  h = await launch()
  await go(h, address)
  const page = await h.page(address)
  await page.getByRole('link').click()
  await expect(sheet(page, 12)).toBeAttached()
  await expect.poll(() => topPlace(page)).toBe('7 0.0')
  await expect(page.getByRole('textbox', { name: 'Page number' })).toHaveValue('7')

  await page.evaluate(() => document.querySelector('[data-testid="pdf-pages"]')!.scrollTo(0, 0))
  await h.app.evaluate(() => {
    const { scbTabs } = globalThis as never as { scbTabs: { active: { id: number }; contentsFor(id: number): Electron.WebContents } }
    scbTabs.contentsFor(scbTabs.active.id).focus()
  })
  await expect.poll(() => topPlace(page)).toBe('1 0.0')
  await shortcut(h, 'PageDown', [])
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-testid="pdf-pages"]')!.scrollTop)).toBeGreaterThan(200)
})

test('Japanese that leaves its letters to the reader, and pictures in JPEG 2000, are drawn', async () => {
  const japanese = [
    '<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UCS2-H /DescendantFonts [5 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /DW 1000 /FontDescriptor 6 0 R >>',
    '<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 6 /FontBBox [-123 -257 1001 910] /ItalicAngle 0 /Ascent 857 /Descent -143 /CapHeight 737 /StemV 93 >>'
  ]
  const picture = Buffer.from('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAIAAAACAAAQcHAAAAAAAPY29scgEAAAAAABEAAADLanAyY/9P/1EAKQAAAAAAIAAAACAAAAAAAAAAAAAAACAAAAAgAAAAAAAAAAAAAQcBAf9SAAwAAAABAAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAASgAB/5PPtAgGx6fgBAF3o+0FAAmgdmZfp+AUDHgRyHWkFJJ6f6fgHgDUx4v3AHAhJJgesesDz6PtBgBnaqrlPwP/2Q==', 'base64').toString('latin1')
  const image = `<< /Type /XObject /Subtype /Image /Width 32 /Height 32 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /JPXDecode /Length ${picture.length} >>\nstream\n${picture}\nendstream`
  const address = await serve(({ url }) => ({
    body: url!.includes('japanese')
      ? pdf([{ width: 600, height: 800, draw: 'BT /F2 40 Tf 60 600 Td <65E5672C8A9E> Tj ET' }], japanese)
      : pdf([{ width: 600, height: 800, draw: 'q 600 0 0 800 0 0 cm /I Do Q', uses: '/XObject << /I 5 0 R >>' }], ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', image])
  }))
  mock = await startAiMock()
  h = await launch(undefined, [], { SCTERRA_AI_URL: `${mock.url}/v1` })
  await go(h, `${address}/japanese.pdf`)
  const page = await h.page('sc://pdf')
  await expect(sheet(page, 1).locator('.textLayer')).toHaveText('日本語')
  // The assistant reads it apart from the page.
  await h.chrome.getByRole('button', { name: 'Assistant' }).click()
  await h.chrome.getByRole('button', { name: 'Use scTerra AI' }).click()
  const box = h.chrome.getByRole('textbox', { name: 'Message the assistant' })
  await box.fill('What does it say?')
  await box.press('Enter')
  await expect.poll(() => mock!.requests.at(-1)?.body.messages?.at(-1)?.content ?? '').toContain('日本語')

  await go(h, `${address}/picture.pdf`)
  await expect(omnibox(h)).toHaveValue(`${address}/picture.pdf`)
  const dark = () =>
    sheet(page, 1).evaluate((holder) => {
      const canvas = holder.querySelector('canvas')!
      const at = (y: number) => canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height * y, 1, 1).data[0]!
      return [at(0.25) < 60, at(0.75) > 200]
    })
  await expect.poll(dark).toEqual([true, true])
})

test('a PDF that answers a form, one only sent to its own site, and one with a % in its name all open', async () => {
  const document = pdf([{ width: 600, height: 800, draw: words('Statement', 60, 700) }])
  const address = await serve(({ url, method, headers }) => {
    if (url === '/') return { body: '<title>Bank</title><form method="post" action="/statement.pdf"><button>Statement</button></form><a href="/guarded.pdf">Guarded</a>', type: 'text/html' }
    if (url === '/statement.pdf' && method !== 'POST') return { body: 'Not like that', type: 'text/html', status: 405 }
    if (url === '/guarded.pdf' && !headers.referer?.startsWith(address)) return { body: 'Go through our site', type: 'text/html', status: 403 }
    return { body: document }
  })
  h = await launch()
  await go(h, address)
  const page = await h.page(address)
  await page.getByRole('link', { name: 'Guarded' }).click()
  await expect(sheet(page, 1).locator('.textLayer')).toHaveText('Statement')

  await go(h, `${address}/100%.pdf`)
  await expect(page.getByRole('toolbar', { name: 'PDF' })).toContainText('100%.pdf')

  // Chromium's own viewer, as asking for it again would be refused.
  await go(h, address)
  await page.getByRole('button', { name: 'Statement' }).click()
  await expect(omnibox(h)).toHaveValue(`${address}/statement.pdf`)
  await expect.poll(() => page.evaluate(() => document.contentType)).toBe('application/pdf')
})

test('links in a PDF go to their place in it, or to their page on the web', async () => {
  let address = ''
  const link = (rect: string, to: string) => `<< /Type /Annot /Subtype /Link /Rect [${rect}] /Border [0 0 0] ${to} >>`
  address = await serve(({ url }) =>
    url === '/doc.pdf'
      ? {
          body: pdf([
            { width: 600, height: 800, draw: words('Part three', 60, 700), has: `/Rotate 90 /Annots [${link('50 690 250 730', '/Dest [8 0 R /XYZ 0 400 null]')} ${link('50 590 250 630', `/A << /S /URI /URI (${address}/web) >>`)} ${link('50 490 250 530', '/A << /S /URI /URI (javascript:alert\\(1\\)) >>')}]` },
            { width: 600, height: 800, draw: words('Two', 60, 700) },
            { width: 600, height: 800, draw: words('Three', 60, 380) },
            { width: 600, height: 800, draw: words('Four', 60, 700) }
          ])
        }
      : html('<h1>On the web</h1>')
  )
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, `${address}/doc.pdf`)
  const page = await h.page('sc://pdf')
  const links = sheet(page, 1).getByRole('link')
  await expect(links).toHaveCount(2)
  // Over the words it stands for, on a page that's turned.
  const [over, text] = [(await links.first().boundingBox())!, (await sheet(page, 1).getByText('Part three').boundingBox())!]
  expect(text.x).toBeGreaterThan(over.x - 2)
  expect(text.x + text.width).toBeLessThan(over.x + over.width + 2)
  expect(text.y).toBeGreaterThan(over.y - 2)
  await links.first().click()
  await expect.poll(() => topPlace(page)).toBe('3 0.5')
  await page.getByRole('button', { name: 'Previous page' }).click()
  await page.getByRole('button', { name: 'Previous page' }).click()
  await links.nth(1).click()
  await expect(omnibox(h)).toHaveValue(`${address}/web`)
  await expect(page.getByRole('heading', { name: 'On the web' })).toBeVisible()
})

/** What the browser does with the open page. */
const act = (run: string) =>
  h.app.evaluate((_, run) => {
    const { scbActions, scbTabs } = globalThis as never as { scbActions: Record<string, (...args: unknown[]) => unknown>; scbTabs: { active: { id: number }; contentsFor(id: number): unknown } }
    if (run.startsWith('highlight:')) return void scbActions.highlight!(scbTabs.contentsFor(scbTabs.active.id), run.slice(10))
    void scbActions[run]!()
  }, run)

const html = (body: string, attributes = '') => ({ body: `<!doctype html><html ${attributes}><meta charset="utf-8"><title>Page</title>${body}`, type: 'text/html' })

test('a translated page keeps the spaces around its links, its code and what someone is writing', async () => {
  const cookies: (string | undefined)[] = []
  let answer: () => void = () => undefined
  let hold = false
  // Google's stand-in, which can be made to wait.
  const google = createServer((request, response) => {
    let sent = ''
    request.on('data', (chunk) => (sent += chunk))
    request.on('end', async () => {
      cookies.push(request.headers.cookie)
      if (hold) await new Promise<void>((done) => (answer = done))
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(new URLSearchParams(sent).getAll('q').map((text) => [text.toUpperCase(), 'en'])))
    })
  })
  await new Promise<void>((done) => google.listen(0, '127.0.0.1', done))
  try {
    const address = await serve(() => ({
      ...html(`<script>document.cookie = 'account=me'</script><p id="said">Click <a href="#">here</a> to see <b>more</b> of it</p>
<pre><code><span>return value</span></code></pre><p translate="no">Brand name</p><div contenteditable>My draft</div>`)
    }))
    h = await launch(undefined, [], { SCB_TRANSLATE_URL: `http://127.0.0.1:${(google.address() as AddressInfo).port}` })
    await go(h, address)
    const page = await h.page(address)
    await expect(page).toHaveTitle('Page')
    await act('translatePage')
    await expect(page.locator('#said')).toHaveText('CLICK HERE TO SEE MORE OF IT')
    for (const left of ['return value', 'Brand name', 'My draft']) await expect(page.getByText(left, { exact: true })).toBeVisible()
    expect(cookies).toEqual([undefined])
    await act('translatePage')
    await expect(page.locator('#said')).toHaveText('Click here to see more of it')

    // Asked again while it's still going, it carries on, and the original can still be put back.
    hold = true
    await act('translatePage')
    await expect.poll(() => cookies.length).toBe(2)
    await act('translatePage')
    await page.waitForTimeout(200)
    answer()
    await expect(page.locator('#said')).toHaveText('CLICK HERE TO SEE MORE OF IT')
    await act('translatePage')
    await expect(page.locator('#said')).toHaveText('Click here to see more of it')
  } finally {
    google.closeAllConnections()
    google.close()
  }
})

test('reader view lays Arabic out from the right, and knows how long Japanese takes to read', async () => {
  const address = await serve(({ url }) =>
    url === '/arabic'
      ? html(`<article><h1>عنوان المقال</h1>${'<p>هذه فقرة طويلة باللغة العربية تكرر نفسها حتى يعتبرها القارئ مقالا كاملا، وفيها فواصل كثيرة.</p>'.repeat(12)}</article>`, 'dir="rtl" lang="ar"')
      : html(`<article><h1>記事</h1>${'<p>これは日本語の長い段落です。読み物として認識されるように何度も繰り返されています、句読点もあります。</p>'.repeat(80)}</article>`, 'lang="ja"')
  )
  h = await launch()
  await go(h, `${address}/arabic`)
  const page = await h.page(address)
  await expect(page).toHaveTitle('Page')
  await act('toggleReader')
  await expect(page.locator('.byline')).toBeVisible()
  expect(await page.locator('main p').first().evaluate((element) => getComputedStyle(element).direction)).toBe('rtl')

  await go(h, `${address}/japanese`)
  await expect(page.locator('article')).toBeVisible()
  await act('toggleReader')
  await expect(page.locator('.byline')).toContainText('8 min read')
})

test('highlights are marked across paragraphs, after an İ, and on pages that write themselves once loaded', async () => {
  const address = await serve(({ url }) =>
    url === '/late'
      ? html("<main></main><script>setTimeout(() => (document.querySelector('main').innerHTML = '<p>These words come late</p>'), 1200)</script>")
      : html('<p>One paragraph ends.</p><p>Another begins in İstanbul.</p><p>The final words here.</p>')
  )
  h = await launch()
  await go(h, address)
  const page = await h.page(address)
  await expect(page).toHaveTitle('Page')
  const marked = () =>
    h.app.evaluate(() => {
      const { scbTabs } = globalThis as never as { scbTabs: { active: { id: number }; contentsFor(id: number): Electron.WebContents } }
      return scbTabs.contentsFor(scbTabs.active.id).executeJavaScriptInIsolatedWorld(1015, [{ code: "[...(CSS.highlights.get('scterra-mark') ?? [])].map(String)" }]) as Promise<string[]>
    })
  await act('highlight:paragraph ends.\n\nAnother begins')
  await expect.poll(marked).toEqual(['paragraph ends.Another begins'])
  await act('highlight:final words')
  await expect.poll(marked).toEqual(['final words', 'paragraph ends.Another begins'])

  await go(h, `${address}/late`)
  await expect(page.getByText('These words come late')).toBeVisible()
  await act('highlight:words come')
  await expect.poll(marked).toEqual(['words come'])
  await page.reload()
  await expect.poll(marked).toEqual(['words come'])
})

test('a JSON page shows long numbers as they were written, draws a long list a part at a time, and copies over plain http', async () => {
  const list = JSON.stringify(Array.from({ length: 60_000 }, (_, id) => ({ id, name: `Item ${id}`, tags: [1, 2] })))
  const ids = '{"id":1234567890123456789,"price":1.10,"count":2}'
  const address = await serve(({ url }) => ({ body: url === '/list.json' ? list : ids, type: 'application/json' }))
  const { port } = new URL(address)
  h = await launch(undefined, ['--host-resolver-rules=MAP printer.test 127.0.0.1'])
  await setSetting(h, { httpsOnly: false })
  await go(h, `http://printer.test:${port}/ids.json`)
  const page = await h.page('printer.test')
  await expect(page.locator('scterra-json')).toBeAttached()
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('DOM.enable')
  /** The viewer's shadow root is closed, to the page and to Playwright, so it's read as the developer tools would. */
  const drawn = async () => {
    const { nodes } = await devtools.send('DOM.getFlattenedDocument', { depth: -1, pierce: true })
    return nodes.filter((node) => node.nodeType === 3).map((node) => ({ text: node.nodeValue, parentId: node.parentId! }))
  }
  const said = (await drawn()).map(({ text }) => text)
  for (const number of ['1234567890123456789', '1.10', '2']) expect(said).toContain(number)
  // Raw is what the site sent, as it's written: once in the page itself, hidden, and once in the viewer.
  expect(said.filter((text) => text === ids)).toHaveLength(2)

  await h.app.evaluate(({ clipboard }) => clipboard.clear())
  const { model } = await devtools.send('DOM.getBoxModel', { nodeId: (await drawn()).find(({ text }) => text === 'Copy')!.parentId })
  await page.mouse.click(model.content[0]! + 5, model.content[1]! + 5)
  await expect.poll(() => h.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(ids)

  const began = Date.now()
  await go(h, `http://printer.test:${port}/list.json`)
  await expect(page.locator('scterra-json')).toBeAttached({ timeout: 6000 })
  await expect.poll(async () => (await drawn()).some(({ text }) => text === 'Show 200 more of 59800')).toBe(true)
  expect(Date.now() - began).toBeLessThan(6000)
})

test('a link that opens a tab only to fetch a file leaves no empty tab, and a file that’s gone says so', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'scb-downloads-'))
  const other = join(folder, 'from this site')
  mkdirSync(other)
  server = createServer(({ url }, response) => {
    if (url === '/files') return void response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Files</title><a target="_blank" href="http://127.0.0.1:' + (server!.address() as AddressInfo).port + '/report">Report</a><button onclick="const tab = window.open(\'\'); setTimeout(() => (tab.location = \'/later\'), 100)">Later</button><button onclick="const tab = window.open(\'\'); tab.document.write(\'Your receipt\'); setTimeout(() => (tab.location = \'/later\'), 100)">Written</button>')
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="report"' }).end('Figures')
  })
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  h = await launch(undefined, ['--host-resolver-rules=MAP files.test 127.0.0.1'])
  // The rule is for the site the link was on, which is not where the file is.
  await setSetting(h, { httpsOnly: false, downloadDir: folder, downloadRules: [{ kind: 'site', match: 'files.test', folder: other }] })
  await go(h, `http://files.test:${port}/files`)
  const page = await h.page('files.test')
  await page.getByRole('link').click()
  await expect.poll(() => readdirSync(other)).toEqual(['report'])
  await expect(h.chrome.getByRole('tab')).toHaveCount(1)
  await expect(h.chrome.getByRole('tab', { selected: true })).toContainText('Files')
  // Opened blank first, and sent to the file once its address is known.
  await page.getByRole('button', { name: 'Later' }).click()
  await expect.poll(() => readdirSync(other)).toEqual(['report', 'report (1)'])
  await expect(h.chrome.getByRole('tab')).toHaveCount(1)
  await page.getByRole('button', { name: 'Written' }).click()
  await expect.poll(() => readdirSync(other)).toEqual(['report', 'report (1)', 'report (2)'])
  await page.waitForTimeout(500)
  await expect(h.chrome.getByRole('tab')).toHaveCount(2)
  await shortcut(h, 'W')
  for (const extra of ['report (1)', 'report (2)']) unlinkSync(join(other, extra))

  // It came with no ending, and can be given one.
  await go(h, 'sc://downloads')
  const downloads = await h.page('sc://downloads')
  await downloads.getByRole('listitem').last().hover()
  await downloads.getByRole('button', { name: 'Rename' }).last().click()
  await downloads.getByRole('textbox').fill('Report.txt')
  await downloads.getByRole('textbox').press('Enter')
  await expect(downloads.getByText('Report.txt')).toBeVisible()
  expect(readdirSync(other)).toEqual(['Report.txt'])
  unlinkSync(join(other, 'Report.txt'))
  await downloads.getByRole('button', { name: 'Open', exact: true }).last().click()
  await expect((await h.overlay()).getByRole('status')).toContainText('Report.txt has been moved or deleted')
})

test('Save page downloads a PDF, and says when a page couldn’t be saved', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'scb-save-'))
  // A name with a space, typed as it is.
  writeFileSync(join(folder, 'tax return.pdf'), pdf([{ width: 600, height: 800, draw: words('Tax', 60, 700) }]))
  const address = await serve(() => html('<h1>Page</h1>'))
  h = await launch()
  await setSetting(h, { downloadDir: folder })
  await go(h, `file://${folder}/tax return.pdf`)
  const page = await h.page('sc://pdf')
  await expect(sheet(page, 1)).toBeVisible()
  await act('savePage')
  await expect.poll(() => readdirSync(folder)).toEqual(['tax return (1).pdf', 'tax return.pdf'])

  await go(h, address)
  await expect(page).toHaveTitle('Page')
  await h.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog
  }, join(folder, 'tax return.pdf', 'inside a file.html'))
  await act('savePage')
  await expect((await h.overlay()).getByRole('status')).toContainText("Couldn't save the page")
})

test('History goes back past its first 200 pages, and a login’s note keeps its lines', async () => {
  h = await launch()
  await h.app.evaluate(() => {
    const { scbCore } = globalThis as never as { scbCore: { services: { history: { recordVisit(url: string, title: string, at: number): void } } } }
    for (let i = 0; i < 450; i++) scbCore.services.history.recordVisit(`https://site${i}.example/`, `Visit number ${i}`, Date.now() - i * 60_000)
  })
  await go(h, 'sc://history')
  const history = await h.page('sc://history')
  const rows = history.getByRole('link', { name: /^Visit number/ })
  await expect(rows).toHaveCount(200)
  await history.getByRole('button', { name: 'Show older pages' }).click()
  await expect(rows).toHaveCount(400)
  await history.getByRole('button', { name: 'Show older pages' }).click()
  await expect(rows).toHaveCount(450)
  await expect(history.getByRole('button', { name: 'Show older pages' })).toHaveCount(0)
  await history.getByRole('textbox', { name: 'Search history' }).fill('449 number')
  await expect(rows).toHaveCount(1)

  await go(h, 'sc://passwords')
  const passwords = await h.page('sc://passwords')
  await passwords.evaluate(async () => {
    const api = (window as never as { scbInternal: { invoke(channel: string, ...args: unknown[]): Promise<unknown> } }).scbInternal
    await api.invoke('passwords:create', 'a long master password')
    await api.invoke('passwords:save', { url: 'https://example.com', username: 'me', password: 'secret-Words-9', note: `Recovery codes\n1111-aaaa\n2222-bbbb\n${'x'.repeat(1500)}` })
  })
  await passwords.reload()
  await passwords.getByRole('listitem').hover()
  await passwords.getByRole('button', { name: 'Edit login' }).click()
  const note = passwords.getByRole('textbox', { name: 'Note' })
  await note.press('End')
  await note.pressSequentially('!')
  await passwords.getByRole('button', { name: 'Save' }).click()
  await expect(passwords.getByRole('textbox', { name: 'Note' })).toHaveCount(0)
  const [login] = (await passwords.evaluate(() => (window as never as { scbInternal: { invoke(channel: string): Promise<{ note: string }[]> } }).scbInternal.invoke('passwords:list'))) as { note: string }[]
  expect(login!.note.split('\n').slice(0, 3)).toEqual(['Recovery codes!', '1111-aaaa', '2222-bbbb'])
})

test('a blocked site can’t carry on in a tab that was already open, nor past its minute', async () => {
  const address = await serve(() => html('<title>Videos</title><h1>Video 1</h1><button onclick="history.pushState({}, \'\', \'/two\'); document.querySelector(\'h1\').textContent = \'Video 2\'">Next</button>'))
  h = await launch()
  const rule = { id: 'r', domain: '127.0.0.1', when: 'focus', days: [], start: '09:00', end: '17:00' }
  await setSetting(h, { blocker: { enabled: true, rules: [rule], messages: [], categories: [], categoryMode: 'off', allowlist: [] } })
  await go(h, `${address}/one`)
  const page = await h.page(address)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading')).toHaveText('Video 2')
  await setSetting(h, { focusMode: true })
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('This site is blocked during Focus Mode')).toBeVisible()

  // A minute, without the wait for it.
  await h.app.evaluate(() => {
    const real = globalThis.setTimeout
    globalThis.setTimeout = ((run: () => void, ms: number) =>
      real(
        ms >= 60_000 && ms < 61_000
          ? () => {
              ;(globalThis as never as { scbCore: { blocker: { passes: Map<string, number> } } }).scbCore.blocker.passes.clear()
              run()
            }
          : run,
        ms >= 60_000 && ms < 61_000 ? 1500 : ms
      )) as typeof setTimeout
  })
  await page.getByRole('button', { name: 'One more minute' }).click()
  await page.getByRole('button', { name: 'Open for one minute' }).click({ timeout: 8000 })
  await expect(page.getByRole('heading')).toHaveText('Video 1')
  await expect(page.getByText('This site is blocked during Focus Mode')).toBeVisible()
})

test('Settings and Archived tabs say when something can’t be done', async () => {
  h = await launch()
  await go(h, 'sc://settings/#ai')
  const settings = await h.page('sc://settings')
  // Turning apps back on goes through the warning, from Reset as from the switch.
  await setSetting(h, { appControl: false })
  await settings.reload()
  const asked = await h.app.evaluateHandle(({ dialog }) => {
    const answers = { response: 1, asked: 0 }
    dialog.showMessageBox = (async () => (answers.asked++, { response: answers.response, checkboxChecked: false })) as never
    return answers
  })
  const apps = settings.getByRole('switch', { name: 'Let it use apps' })
  await settings.getByRole('button', { name: 'Reset Let it use apps to default' }).click()
  await expect.poll(() => asked.evaluate((answers) => answers.asked)).toBe(1)
  await expect(apps).not.toBeChecked()
  await asked.evaluate((answers) => void (answers.response = 0))
  await settings.getByRole('button', { name: 'Reset Let it use apps to default' }).click()
  await expect(apps).toBeChecked()
  await settings.reload()
  await expect(apps).toBeChecked()

  await go(h, 'sc://archive')
  const archive = await h.page('sc://archive')
  await archive.getByRole('textbox', { name: 'Name for this set of tabs' }).fill('Morning')
  await archive.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(archive.getByRole('alert')).toHaveText('No web pages are open to save.')
})

test('an import from another browser that fails says so', async () => {
  test.skip(process.platform !== 'linux', 'Where the other browser is, by HOME')
  const home = mkdtempSync(join(tmpdir(), 'scb-home-'))
  const chrome = join(home, '.config', 'google-chrome', 'Default')
  mkdirSync(chrome, { recursive: true })
  writeFileSync(join(chrome, 'Bookmarks'), 'cut off half w')
  h = await launch(undefined, [], { HOME: home, XDG_CONFIG_HOME: join(home, '.config') })
  await go(h, 'sc://settings/#data')
  const settings = await h.page('sc://settings')
  await settings.getByRole('button', { name: 'Import', exact: true }).first().click()
  await expect(settings.getByRole('alert')).toContainText('Couldn’t read Google Chrome’s files')
})

test('a quiz saved as a PDF has its answers, as there’s nothing to press there', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'scb-quiz-'))
  h = await launch()
  await setSetting(h, { saveChats: true })
  const report = { title: 'Bus quiz', summary: '', theme: 'clean', blocks: [{ type: 'quiz', items: [{ question: 'What is a headway?', answer: 'The time between buses.' }] }] }
  await h.chrome.evaluate(
    (content) => (window as never as { scb: { invoke(channel: string, ...args: unknown[]): Promise<unknown> } }).scb.invoke('chats:save', 'quiz', [{ role: 'user', content: 'Quiz me' }, { role: 'assistant', content }]),
    `Here.\n\n\`\`\`scterra-report\n${JSON.stringify(report)}\n\`\`\``
  )
  await go(h, 'sc://assistant/?chat=quiz')
  const page = await h.page('sc://assistant/?chat=')
  await page.getByRole('button', { name: 'Open report' }).click()
  await h.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog
  }, join(folder, 'quiz.pdf'))
  const pane = page.getByRole('region', { name: 'Report' })
  await pane.getByRole('button', { name: 'Download' }).click()
  await pane.getByRole('menuitem', { name: 'PDF', exact: true }).click()
  await expect(pane.getByRole('status')).toHaveText('Saved')
  await go(h, `file://${folder}/quiz.pdf`)
  await expect(sheet(await h.page('sc://pdf'), 1)).toContainText('The time between buses.')
})

test('words typed just before a tab or the window closes are kept', async () => {
  h = await launch()
  const kept = () =>
    h.app.evaluate(() => {
      const { scbCore } = globalThis as never as { scbCore: { highlights: { add(url: string, title: string, text: string): void; list(): { note: string }[] } } }
      if (scbCore.highlights.list().length === 0) scbCore.highlights.add('https://example.com/post', 'Post', 'Some marked words')
      return scbCore.highlights.list().map((highlight) => highlight.note)
    })
  await kept()
  await shortcut(h, 'T')
  await expect(h.chrome.getByRole('tab')).toHaveCount(2)
  await go(h, 'sc://highlights')
  const page = await h.page('sc://highlights')
  await page.getByRole('button', { name: 'Some marked words' }).hover()
  await page.getByRole('button', { name: 'Add a note' }).click()
  await page.getByRole('textbox', { name: 'Note' }).pressSequentially('Ask Sam about this')
  await shortcut(h, 'W')
  await expect(h.chrome.getByRole('tab')).toHaveCount(1)
  await expect.poll(kept).toEqual(['Ask Sam about this'])

  // The new tab's notes wait half a second before they're saved, and scTerra can close within it.
  const config = await h.chrome.evaluate(async () => (await (window as never as { scb: { invoke(channel: string): Promise<{ newTab: object }> } }).scb.invoke('settings:get')).newTab)
  await setSetting(h, { newTab: { ...config, widgets: [{ id: 'notes', size: 'full' }] } })
  await go(h, 'sc://newtab')
  const newTab = await h.page('sc://newtab')
  await newTab.getByRole('textbox', { name: 'Notes' }).fill('Milk, bread')
  await h.close()
  h = await launch(h.profile)
  await go(h, 'sc://newtab')
  await expect((await h.page('sc://newtab')).getByRole('textbox', { name: 'Notes' })).toHaveValue('Milk, bread')
})

test('blurring a screenshot hides big words too, and a finger can draw', async () => {
  const address = await serve(() => html('<body style="margin:0"><div style="font:700 64px sans-serif;padding:40px">INV-20417</div>'))
  h = await launch()
  await go(h, address)
  await expect(await h.page(address).then((page) => page.getByText('INV'))).toBeVisible()
  await act('screenshotMarkup')
  const page = await h.page('sc://markup')
  const canvas = page.getByLabel('Screenshot to draw on')
  await expect.poll(() => canvas.evaluate((node: HTMLCanvasElement) => node.width)).toBeGreaterThan(400)
  await page.getByRole('button', { name: 'Blur' }).click()
  const box = (await canvas.boundingBox())!
  const shown = await canvas.evaluate((node: HTMLCanvasElement) => node.getBoundingClientRect().width / node.width)
  const [x, y] = [box.x + 36 * shown, box.y + 34 * shown]
  // By touch, which the page mustn't take for scrolling.
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  await touch('touchStart', [{ x, y }])
  for (let step = 1; step <= 8; step++) await touch('touchMove', [{ x: x + (step / 8) * 420 * shown, y: y + (step / 8) * 86 * shown }])
  await touch('touchEnd', [])
  // The shortest run of one shade across the middle of the words, against how tall they are.
  const run = await canvas.evaluate((node: HTMLCanvasElement) => {
    const { data } = node.getContext('2d')!.getImageData(40, 75, 380, 1)
    const edges = Array.from({ length: 379 }, (_, i) => i + 1).filter((i) => data[i * 4] !== data[(i - 1) * 4])
    return Math.min(...edges.slice(1).map((edge, i) => edge - edges[i]!))
  })
  expect(run).toBeGreaterThanOrEqual(20)
})

test('a page watched from a container is read with its sign-in', async () => {
  const address = await serve(({ headers }) => html(`<p>${headers.cookie?.includes('signed=in') ? 'Your order has shipped' : 'Sign in to see your order'}</p>`))
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  const watched = () =>
    h.app.evaluate(() => (globalThis as never as { scbCore: { watcher: { list(): { lastText: string; error: string | null; lastCheckedAt: number | null }[] } } }).scbCore.watcher.list().map(({ lastText, error, lastCheckedAt }) => [lastText, error, lastCheckedAt !== null]))
  await h.app.evaluate(({ session }, url) => session.fromPartition('persist:container-work').cookies.set({ url, name: 'signed', value: 'in' }), address)
  // Added as the menu does, with the tab's container.
  await h.app.evaluate((_, address) => void (globalThis as never as { scbCore: { watcher: { add(url: string, title: string, selector: null, container: string): Promise<unknown> } } }).scbCore.watcher.add(address, 'Order', null, 'work'), address)
  await expect.poll(watched, { timeout: 15_000 }).toEqual([['Your order has shipped', null, true]])
})

test('a site that’s been forgotten stays out of history while its tab only sits there', async () => {
  const address = await serve(({ url }) => html(`<h1>Page ${url}</h1><a href="/next">Next</a><script>history.replaceState({}, '', location.pathname)</script>`))
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await go(h, `${address}/first`)
  const page = await h.page(address)
  await expect(page.getByRole('heading')).toHaveText('Page /first')
  const visits = () => h.app.evaluate(() => (globalThis as never as { scbCore: { services: { history: { list(query: string, limit: number, offset: number): { url: string }[] } } } }).scbCore.services.history.list('', 10, 0).map(({ url }) => new URL(url).pathname))
  await expect.poll(visits).toEqual(['/first'])
  await h.app.evaluate(() => (globalThis as never as { scbCore: { forgetSite(base: string): Promise<void> } }).scbCore.forgetSite('127.0.0.1'))
  const again = await h.page(address)
  await expect(again.getByRole('heading')).toHaveText('Page /first')
  expect(await visits()).toEqual([])
  // Used again, it's browsing as before.
  await h.app.evaluate(() => {
    const { scbTabs } = globalThis as never as { scbTabs: { active: { id: number }; contentsFor(id: number): Electron.WebContents } }
    const contents = scbTabs.contentsFor(scbTabs.active.id)
    for (const type of ['keyDown', 'keyUp'] as const) contents.sendInputEvent({ type, keyCode: 'Tab' })
    for (const type of ['keyDown', 'char', 'keyUp'] as const) contents.sendInputEvent({ type, keyCode: 'Return' })
  })
  await expect.poll(visits).toEqual(['/next'])
})

test('the Focus page follows the timer when it’s started and stopped elsewhere', async () => {
  h = await launch()
  await go(h, 'sc://focus')
  const page = await h.page('sc://focus')
  const study = (run: 'start' | 'stop') =>
    h.app.evaluate((_, run) => {
      const { study } = (globalThis as never as { scbCore: { study: { subjects(): { id: string }[]; start(id: string): void; stop(): void } } }).scbCore
      if (run === 'start') study.start(study.subjects()[0]!.id)
      else study.stop()
    }, run)
  const timer = page.getByRole('region', { name: 'Timer' })
  await expect(timer.getByRole('button', { name: /^Start/ })).toBeVisible()
  await study('start')
  await expect(timer.getByRole('button', { name: 'Pause' })).toBeVisible()
  await study('stop')
  await expect(timer.getByRole('button', { name: /^Start/ })).toBeVisible()
})

test('changing a password on a site offers to save the new one, and a sign-in in a frame takes what’s filled', async () => {
  const change = `<form onsubmit="event.preventDefault(); document.title = 'Changed'"><p>Profile name <input name="nickname" value="Sammy"></p><label>Old password <input id="old" type="password" name="password"></label><label>Password <input id="next" type="password" name="password1"></label><label>Again <input id="again" type="password" name="password2"></label><button>Change</button></form>`
  // Keeps its own copy of the value, as React does, and only hears of a change it hasn't made itself.
  const framed = `<form><input id="u" name="username"><input id="p" type="password"><output></output></form><script>
    const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    for (const el of document.querySelectorAll('input')) {
      let known = ''
      Object.defineProperty(el, 'value', { get: () => own.get.call(el), set: (value) => { known = value; own.set.call(el, value) } })
      el.addEventListener('input', () => { if (own.get.call(el) !== known) document.querySelector('output').textContent += el.id + ' ' })
    }
  </script>`
  const address = await serve(({ url }) => html(url === '/change' ? change : url === '/frame' ? framed : '<iframe src="/frame" width="600" height="200"></iframe>'))
  h = await launch()
  await setSetting(h, { httpsOnly: false, passwordAutoFill: false })
  await go(h, 'sc://passwords')
  const passwords = await h.page('sc://passwords')
  const saved = () => passwords.evaluate(async () => {
    const api = (window as never as { scbInternal: { invoke(channel: string, ...args: unknown[]): Promise<unknown> } }).scbInternal
    const list = (await api.invoke('passwords:list')) as { id: string; username: string }[]
    return Promise.all(list.map(async ({ id, username }) => [username, await api.invoke('passwords:reveal', id)]))
  })
  await passwords.evaluate(async (url) => {
    const api = (window as never as { scbInternal: { invoke(channel: string, ...args: unknown[]): Promise<unknown> } }).scbInternal
    await api.invoke('passwords:create', 'a long master password')
    await api.invoke('passwords:save', { url, username: 'sam', password: 'old-Secret-1', note: '' })
  }, address)
  await shortcut(h, 'T')
  await go(h, `${address}/change`)
  const site = await h.page(address)
  await site.locator('#old').fill('old-Secret-1')
  await site.locator('#next').fill('new-Secret-2')
  await site.locator('#again').fill('new-Secret-2')
  await site.getByRole('button', { name: 'Change' }).click()
  const prompt = (await h.overlay()).getByRole('dialog', { name: /password/i })
  await expect(prompt).toContainText('sam')
  await prompt.getByRole('button', { name: 'Update' }).click()
  await expect.poll(saved).toEqual([['sam', 'new-Secret-2']])

  await go(h, `${address}/frames`)
  const frame = site.frameLocator('iframe')
  await expect(frame.locator('#p')).toBeVisible()
  await h.app.evaluate(({ Menu }) => {
    const realm = globalThis as never as { lastMenu: unknown }
    Menu.buildFromTemplate = ((template: unknown) => ((realm.lastMenu = template), { popup: () => undefined })) as never
  })
  await shortcut(h, 'L', ['control', 'shift'])
  await expect.poll(() => h.app.evaluate(() => (globalThis as never as { lastMenu?: { label?: string }[] }).lastMenu?.some((row) => row.label === 'sam') ?? false)).toBe(true)
  await h.app.evaluate(() => (globalThis as never as { lastMenu: { label?: string; click(): void }[] }).lastMenu.find((row) => row.label === 'sam')!.click())
  await expect(frame.locator('output')).toHaveText('u p ')
})
