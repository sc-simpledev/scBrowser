import { createServer, type Server, type ServerResponse } from 'node:http'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { encodeQr } from '../packages/shared/src/qr'
import { activeTab, go, launch, titled, type Harness } from './app'

/* Reading QR codes in pictures, with real ones made here and served from this computer. */
let h: Harness
let server: Server
let asked: string[] = []

/** A grey PNG, made by hand: `at` gives each dot, 0 to 255. */
function png(width: number, height: number, at: (x: number, y: number) => number): Buffer {
  const rows = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows[y * (width + 1) + 1 + x] = at(x, y)
  const crc = (data: Buffer) => {
    let sum = ~0
    for (const byte of data) {
      sum ^= byte
      for (let bit = 0; bit < 8; bit++) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0)
    }
    return ~sum >>> 0
  }
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/** A code of `scale` dots a square, at a place in a bigger picture of soft blobs, turned or inverted if asked. */
function picture(text: string, { scale = 6, width = 0, height = 0, left = 0, top = 0, turn = 0, inverted = false } = {}): Buffer {
  const code = encodeQr(text)!
  const side = (code.size + 8) * scale
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  return png(width || side, height || side, (x, y) => {
    // Back from the picture to the code's own squares, about its middle.
    const [dx, dy] = [x - left - side / 2, y - top - side / 2]
    const [cx, cy] = [Math.floor((dx * cos + dy * sin + side / 2) / scale) - 4, Math.floor((-dx * sin + dy * cos + side / 2) / scale) - 4]
    const inside = cx >= -4 && cy >= -4 && cx < code.size + 4 && cy < code.size + 4
    if (!inside) return 128 + Math.round(60 * Math.sin(x / 37) * Math.cos(y / 23) + 40 * Math.sin((x + y) / 11))
    const dark = !!code.modules[cy]?.[cx]
    return dark !== inverted ? 20 : 235
  })
}

type Served = string | Buffer | ((response: ServerResponse) => void)
async function serve(files: Record<string, Served>): Promise<(address: string) => string> {
  asked = []
  server = createServer((request, response) => {
    asked.push(request.url!)
    const file = files[request.url!]
    if (typeof file === 'function') return file(response)
    response.writeHead(file ? 200 : 404, { 'content-type': typeof file === 'string' ? 'text/html' : 'image/png' })
    response.end(typeof file === 'string' ? file.replaceAll('PORT', String((server.address() as AddressInfo).port)) : (file ?? 'not found'))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  return (address) => `http://${address.replace(/^([^/]*)/, `$1:${port}`)}`
}

test.beforeEach(async () => {
  h = await launch(undefined, ['--host-resolver-rules=MAP *.test 127.0.0.1'])
  await h.chrome.evaluate(() => window.scb.invoke('settings:set', { httpsOnly: false }))
})
test.afterEach(async () => {
  await h.close().catch(() => undefined)
  server.close()
})

async function open(address: string): Promise<Page> {
  await go(h, address)
  const page = await h.page(address)
  await page.waitForLoadState('load')
  return page
}
const result = async () => (await h.overlay()).getByRole('dialog', { name: 'QR code' })
/** Real presses, sent to the page as the mouse does: Playwright's own go round Chromium's input, where scTerra listens. */
async function press(page: Page, on: Locator, button: 'left' | 'right', times: number, zoom = 1): Promise<void> {
  // A picture is read at most every quarter of a second, which no hand is quicker than.
  await page.waitForTimeout(300)
  await on.scrollIntoViewIfNeeded()
  const box = (await on.boundingBox())!
  const [x, y] = [Math.round((box.x + box.width / 2) * zoom), Math.round((box.y + box.height / 2) * zoom)]
  await h.app.evaluate(({ webContents }, { url, x, y, button, times }) => {
    const contents = webContents.getAllWebContents().find((one) => one.getURL() === url)!
    contents.focus()
    contents.sendInputEvent({ type: 'mouseMove', x, y })
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      contents.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount })
      contents.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount })
    }
  }, { url: page.url(), x, y, button, times })
}
const readFromMenu = async (page: Page, on: Locator) => {
  await press(page, on, 'right', 1)
  await (await h.overlay()).getByRole('menuitem', { name: 'Read QR code' }).click()
}

test('the picture’s menu reads its code, shows the whole address, and opens it only when asked', async () => {
  const at = await serve({
    '/': titled('Poster', '<img id="code" src="http://pictures.test:PORT/code.png" width="260">'),
    '/code.png': picture('http://menu.test/table/42?from=poster&with=everything')
  })
  const page = await open(at('site.test/'))
  await readFromMenu(page, page.locator('#code'))
  const shown = await result()
  await expect(shown).toContainText('menu.test')
  await expect(shown).toContainText('http://menu.test/table/42?from=poster&with=everything')
  await expect(shown).toContainText('isn’t secure')
  expect(asked.some((address) => address.startsWith('/table'))).toBe(false)

  await shown.getByRole('button', { name: 'Copy' }).click()
  expect(await h.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('http://menu.test/table/42?from=poster&with=everything')
  await expect(shown).toHaveCount(0)
})

test('a double-click reads a code too, and Open makes a tab of it', async () => {
  const files: Record<string, Served> = { '/page': titled('Page', '<img id="code" src="/code.png" width="240">'), '/next': titled('Next page') }
  const at = await serve(files)
  // Only now, as the address has the port in it.
  files['/code.png'] = picture(at('site.test/next'))
  const page = await open(at('site.test/page'))
  await press(page, page.locator('#code'), 'left', 2)
  const shown = await result()
  await expect(shown).toContainText('/next')
  await shown.getByRole('button', { name: 'Open' }).click()
  await expect(activeTab(h)).toHaveText('Next page')
  await expect(shown).toHaveCount(0)
})

test('codes that are turned, inverted, tiny, drawn, in a frame, behind something or a background are read', async () => {
  const at = await serve({
    '/': titled('Many', `
      <style>img, canvas, .back { display: block; margin: 8px } .over { position: relative; width: 240px } .over span { position: absolute; inset: 0 }</style>
      <img id="turned" src="/turned.png" width="300"><img id="inverted" src="/inverted.png" width="240"><img id="tiny" src="/tiny.png">
      <img id="corner" src="/corner.png" width="700">
      <canvas id="drawn" width="240" height="240"></canvas>
      <div class="over" id="covered"><img src="/covered.png" width="240"><span></span></div>
      <div class="back" id="back" style="width:240px;height:240px;background:url(/back.png) 0 0 / 240px 240px"></div>
      <iframe id="frame" src="http://frame.test:PORT/frame" width="320" height="320"></iframe>
      <script>const image = new Image(); image.onload = () => document.getElementById('drawn').getContext('2d').drawImage(image, 0, 0, 240, 240); image.src = '/drawn.png'</script>`),
    '/turned.png': picture('turned', { scale: 7, width: 340, height: 340, left: 55, top: 55, turn: 0.35 }),
    '/inverted.png': picture('inverted', { inverted: true }),
    '/tiny.png': picture('tiny', { scale: 3 }),
    '/corner.png': picture('corner', { scale: 6, width: 1400, height: 900, left: 1180, top: 690 }),
    '/drawn.png': picture('drawn'),
    '/covered.png': picture('covered'),
    '/back.png': picture('back'),
    '/frame': '<body style="margin:20px"><img src="/framed.png" width="240">',
    '/framed.png': picture('framed')
  })
  const page = await open(at('site.test/'))
  const shown = await result()
  for (const id of ['turned', 'inverted', 'tiny', 'corner', 'drawn', 'covered', 'back']) {
    await press(page, page.locator(`#${id}`), 'left', 2)
    await expect(shown, id).toContainText(id)
  }
  // Playwright's own mouse, as only it reaches into another site's frame. Chromium drops presses on
  // one that has only just moved, so nobody is tricked into them.
  await page.locator('#frame').scrollIntoViewIfNeeded()
  const box = (await page.locator('#frame').boundingBox())!
  await page.waitForTimeout(800)
  await page.mouse.dblclick(box.x + 150, box.y + 150)
  await expect(shown).toContainText('framed')
})

test('the menu has the row for a drawing and a covered picture, and it’s right on a zoomed page', async () => {
  const at = await serve({
    '/': titled('Zoomed', `<p id="words">Only words here</p><canvas id="drawn" width="200" height="200" style="display:block"></canvas>
      <div id="covered" style="position:relative;width:200px"><img src="/covered.png" width="200"><span style="position:absolute;inset:0"></span></div>
      <script>const image = new Image(); image.onload = () => document.getElementById('drawn').getContext('2d').drawImage(image, 0, 0, 200, 200); image.src = '/drawn.png'</script>`),
    '/drawn.png': picture('drawn'),
    '/covered.png': picture('covered')
  })
  const page = await open(at('site.test/'))
  const shown = await result()
  const overlay = await h.overlay()
  for (const zoom of [1, 1.5, 0.75]) {
    await h.app.evaluate(({ webContents }, { url, zoom }) => webContents.getAllWebContents().find((one) => one.getURL() === url)!.setZoomFactor(zoom), { url: page.url(), zoom })
    await page.waitForTimeout(300)
    for (const id of ['drawn', 'covered']) {
      await press(page, page.locator(`#${id}`), 'right', 1, zoom)
      await overlay.getByRole('menuitem', { name: 'Read QR code' }).click()
      await expect(shown, `${id} at ${zoom}`).toContainText(id)
      await press(page, page.locator(`#${id}`), 'left', 1, zoom)
      await expect(shown).toHaveCount(0)
      await press(page, page.locator(`#${id}`), 'left', 2, zoom)
      await expect(shown, `${id} at ${zoom}`).toContainText(id)
      await h.app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((one) => one.getURL() === url)!.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }), page.url())
      await expect(shown).toHaveCount(0)
    }
  }
  await press(page, page.locator('#words'), 'right', 1, 0.75)
  await expect(overlay.getByRole('menuitem', { name: 'Reload' })).toBeVisible()
  await expect(overlay.getByRole('menuitem', { name: 'Read QR code' })).toHaveCount(0)
})

test('a picture shown too small is read from the picture itself, from the menu', async () => {
  const at = await serve({
    '/': titled('Small', '<img id="far" src="http://pictures.test:PORT/far.png" width="100"><img id="made" width="100"><script>fetch("/made.png").then((r) => r.blob()).then((blob) => (document.getElementById("made").src = URL.createObjectURL(blob)))</script>'),
    '/far.png': picture('a code far too small to see on the page', { scale: 5, width: 1600, height: 1600, left: 700, top: 700 }),
    '/made.png': picture('one the page made itself, just as small', { scale: 5, width: 1600, height: 1600, left: 700, top: 700 })
  })
  const page = await open(at('site.test/'))
  const shown = await result()
  await readFromMenu(page, page.locator('#far'))
  await expect(shown).toContainText('far too small')
  await readFromMenu(page, page.locator('#made'))
  await expect(shown).toContainText('the page made itself')
})

test('does nothing where there’s no code, where the page wants the double-click, for a made-up one, or turned off', async () => {
  const at = await serve({
    '/': titled('Quiet', `<img id="photo" src="/photo.png" width="300"><img id="own" src="/code.png" width="240"><img id="code" src="/code.png" width="240">
      <script>window.liked = 0; own.addEventListener('dblclick', (event) => { liked++; event.preventDefault() })</script>`),
    '/photo.png': png(600, 400, (x, y) => 128 + Math.round(90 * Math.sin(x / 19) * Math.cos(y / 13))),
    '/code.png': picture('a secret code')
  })
  const page = await open(at('site.test/'))
  const overlay = await h.overlay()
  const shown = await result()
  await press(page, page.locator('#photo'), 'left', 2)
  await press(page, page.locator('#own'), 'left', 2)
  await page.evaluate(() => document.getElementById('code')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 50, clientY: 700 })))
  await page.waitForTimeout(1500)
  await expect(shown).toHaveCount(0)
  await expect(overlay.getByRole('status')).toHaveCount(0)
  expect(await page.evaluate(() => (window as never as { liked: number }).liked)).toBe(1)

  await h.chrome.evaluate(() => window.scb.invoke('settings:set', { qrDoubleClick: false }))
  await press(page, page.locator('#code'), 'left', 2)
  await page.waitForTimeout(1000)
  await expect(shown).toHaveCount(0)

  // Asked for, it says so when there's nothing.
  await readFromMenu(page, page.locator('#photo'))
  await expect(overlay.getByText('No QR code found in this picture')).toBeVisible()
})

test('what mustn’t be opened is only shown, a link for an app is asked about, and going back to the page puts it away', async () => {
  const at = await serve({
    '/': titled('Codes', ['script', 'wifi', 'lookalike', 'mail'].map((id) => `<img id="${id}" src="/${id}.png" width="240">`).join('')),
    '/script.png': picture('javascript:document.title="taken"'),
    '/wifi.png': picture('WIFI:T:WPA;S:Cafe;P:flat white;;'),
    '/lookalike.png': picture('https://bank.test@аpple.com/' + 'id/'.repeat(120)),
    '/mail.png': picture('mailto:someone@example.com')
  })
  const page = await open(at('site.test/'))
  const shown = await result()
  await press(page, page.locator('#script'), 'left', 2)
  await expect(shown).toContainText('javascript:document.title')
  await expect(shown.getByRole('button', { name: /Open/ })).toHaveCount(0)

  await press(page, page.locator('#wifi'), 'left', 2)
  await expect(shown).toContainText('Cafe')
  await expect(shown.getByRole('button', { name: /Open/ })).toHaveCount(0)
  await shown.getByRole('button', { name: 'Copy password' }).click()
  expect(await h.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('flat white')

  await press(page, page.locator('#lookalike'), 'left', 2)
  await expect(shown).toContainText('xn--pple-43d.com')
  // However long the address is, what's wrong with it stays in sight.
  await expect(shown.getByText('letters from another alphabet')).toBeInViewport({ ratio: 1 })
  await expect(shown.getByText('The part before the @ isn’t the site')).toBeInViewport({ ratio: 1 })

  await press(page, page.locator('#mail'), 'left', 2)
  await expect(shown).toContainText('mailto:someone@example.com')
  await expect(shown.getByRole('button', { name: 'Open in an app' })).toBeVisible()
  await press(page, page.locator('h1'), 'left', 1)
  await expect(shown).toHaveCount(0)
})

test('a file that never ends, or unpacks to an enormous picture, is given up on, and the next is still read', async () => {
  const photo = png(400, 400, (x, y) => 128 + Math.round(90 * Math.sin(x / 19) * Math.cos(y / 13)))
  // The page gets a plain picture, and whoever asks for it again gets the bad one.
  const then = (next: (response: ServerResponse) => void) => {
    let first = true
    return (response: ServerResponse) => {
      response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' })
      if (first) response.end(photo)
      else next(response)
      first = false
    }
  }
  let sent = 0
  const at = await serve({
    '/': titled('Traps', '<img id="endless" src="/endless.png" width="200"><img id="huge" src="/huge.png" width="200"><img id="code" src="/code.png" width="200">'),
    '/endless.png': then((response) => {
      const more = () => {
        while (!response.destroyed && response.write(Buffer.alloc(1_000_000))) sent += 1
        if (!response.destroyed) response.once('drain', () => ((sent += 1), more()))
      }
      more()
    }),
    '/huge.png': then((response) => response.end(png(12_000, 12_000, () => 0))),
    '/code.png': picture('still here')
  })
  const page = await open(at('site.test/'))
  const overlay = await h.overlay()
  for (const id of ['endless', 'huge']) {
    await readFromMenu(page, page.locator(`#${id}`))
    await expect(overlay.getByText('No QR code found in this picture'), id).toBeVisible({ timeout: 9000 })
    await expect(overlay.getByText('No QR code found in this picture')).toHaveCount(0, { timeout: 15_000 })
  }
  expect(sent).toBeLessThan(200)
  await readFromMenu(page, page.locator('#code'))
  await expect(await result()).toContainText('still here')
})

test('a private window reads them too', async () => {
  await h.close()
  h = await launch(undefined, [`--private=${mkdtempSync(join(tmpdir(), 'scterra-private-'))}`, '--host-resolver-rules=MAP *.test 127.0.0.1'])
  const at = await serve({ '/': titled('Private', '<img id="code" src="/code.png" width="240">'), '/code.png': picture('kept private') })
  await h.chrome.evaluate(() => window.scb.invoke('settings:set', { httpsOnly: false }))
  const page = await open(at('site.test/'))
  await press(page, page.locator('#code'), 'left', 2)
  await expect(await result()).toContainText('kept private')
})
