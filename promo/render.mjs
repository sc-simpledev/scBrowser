/**
 * Draws the film's frames, or a few of them to look at.
 *   node promo/render.mjs <pictures> <out> all [part] [of]   every frame, or one share of them
 *   node promo/render.mjs <pictures> <out> 1.2,6.5,14        just these moments, as PNG
 * CHROMIUM names a browser to use in place of Playwright's own.
 * <pictures> is what e2e/promo-capture.spec.ts took. See promo/README.md.
 */
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize, resolve } from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright')
const FPS = 60
const root = resolve(import.meta.dirname, '..')
const [pictures, out, which, part = '0', of = '1'] = process.argv.slice(2)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }

const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  const file = path.startsWith('/pictures/') ? join(pictures, path.slice(10)) : join(root, path)
  if (!existsSync(file)) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=3600' })
  createReadStream(file).pipe(res)
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--force-color-profile=srgb'] })
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (error) => console.error('In the page:', error.message))
await page.goto(`http://127.0.0.1:${server.address().port}/promo/film.html`)
await page.evaluate(() => document.fonts.load('600 96px "Familjen Grotesk"'))
const cues = await page.evaluate(() => film.cues)
writeFileSync(join(out, 'cues.json'), JSON.stringify(cues))
const cdp = await page.context().newCDPSession(page)
const draw = async (t, file) => {
  // Two frames, so what's photographed is what was just drawn.
  await page.evaluate(async (t) => {
    await film.seek(t)
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }, t)
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
  writeFileSync(file, Buffer.from(data, 'base64'))
}
if (which === 'all') {
  const frames = Math.round(cues.length * FPS)
  const [from, to] = [Math.floor((frames * part) / of), Math.floor((frames * (+part + 1)) / of)]
  for (let i = from; i < to; i++) await draw(i / FPS, join(out, `${String(i).padStart(5, '0')}.png`))
} else {
  for (const t of which.split(',')) await draw(+t, join(out, `at-${t}.png`))
}
await browser.close()
server.close()
