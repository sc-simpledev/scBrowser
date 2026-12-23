import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:https'
import { createServer as createSocketServer, type AddressInfo, type Server as SocketServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startAiMock, type AiMock } from './aiMock'
import { launch, newProfile, setSetting, type Harness } from './app'

/**
 * scTerra filled in as someone's own, for pictures of it: a few made-up articles to read, briefs,
 * logins, connections and a code project. Used by the website's pictures and the film
 * (`site-capture.spec.ts`, `promo-capture.spec.ts`), so both show the same person's browser.
 *
 * Pictures are of the whole window, so it needs a display of its own at twice the window's size:
 * Xvfb :97 -screen 0 2880x1800x24
 */

const HOST = 'fieldnotes.example'

// ---- The sample site: a small magazine about maps, with its pictures drawn here.

/** Smooth noise that's the same every time. */
function noise(seed: number) {
  const at = (x: number, y: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453
    return n - Math.floor(n)
  }
  const ease = (t: number) => t * t * (3 - 2 * t)
  const one = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [ease(x - i), ease(y - j)]
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
  }
  return (x: number, y: number) => one(x, y) * 0.55 + one(x * 2.1, y * 2.1) * 0.28 + one(x * 4.3, y * 4.3) * 0.17
}

/** The outlines of `height` at one level, joined into closed shapes (marching squares). */
function contour(height: (x: number, y: number) => number, level: number, width: number, tall: number, step: number): string {
  const ends = new Map<string, [number, number]>()
  const points = new Map<string, [number, number]>()
  const key = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`
  // Past the edge counts as low, so a shape that runs off the picture is closed along it.
  const value = (x: number, y: number) => (x < 0 || y < 0 || x > width || y > tall ? -1 : height(x, y) - level) || 1e-9
  for (let y = -step; y < tall + step; y += step)
    for (let x = -step; x < width + step; x += step) {
      const [a, b, c, d] = [value(x, y), value(x + step, y), value(x + step, y + step), value(x, y + step)]
      const top: [number, number] = [x + (step * a) / (a - b), y]
      const right: [number, number] = [x + step, y + (step * b) / (b - c)]
      const bottom: [number, number] = [x + (step * d) / (d - c), y + step]
      const left: [number, number] = [x, y + (step * a) / (a - d)]
      const lines: Record<number, [[number, number], [number, number]][]> = {
        1: [[left, top]], 2: [[top, right]], 3: [[left, right]], 4: [[right, bottom]], 5: [[left, bottom], [right, top]], 6: [[top, bottom]], 7: [[left, bottom]],
        8: [[bottom, left]], 9: [[bottom, top]], 10: [[top, left], [bottom, right]], 11: [[bottom, right]], 12: [[right, left]], 13: [[right, top]], 14: [[top, left]]
      }
      for (const [from, to] of lines[(a > 0 ? 1 : 0) + (b > 0 ? 2 : 0) + (c > 0 ? 4 : 0) + (d > 0 ? 8 : 0)] ?? []) {
        ends.set(key(...from), to)
        points.set(key(...from), from)
      }
    }
  let path = ''
  while (ends.size) {
    let at = ends.keys().next().value as string
    const start = points.get(at)!
    path += `M${start[0].toFixed(1)} ${start[1].toFixed(1)}`
    while (ends.has(at)) {
      const next = ends.get(at)!
      ends.delete(at)
      path += `L${next[0].toFixed(1)} ${next[1].toFixed(1)}`
      at = key(...next)
    }
    path += 'Z'
  }
  return path
}

const WIDTH = 1200
const TALL = 420

/** A chart of an island, with soundings, as if from an old survey. */
function islandChart(): string {
  const rough = noise(9)
  const height = (x: number, y: number) => {
    const far = Math.hypot((x - 640) / 430, (y - 215) / 190)
    return 1.02 - far * 0.92 + (rough(x / 150, y / 150) - 0.5) * 0.85
  }
  const sea = [0.02, 0.14, 0.26, 0.38].map((level, i) => `<path d="${contour(height, level, WIDTH, TALL, 6)}" fill="${['#cfe6e6', '#c0dedf', '#aed4d6', '#9bc9cc'][i]}"/>`)
  const land = contour(height, 0.5, WIDTH, TALL, 6)
  const hills = [0.6, 0.7, 0.8, 0.9, 1].map((level) => `<path d="${contour(height, level, WIDTH, TALL, 6)}" fill="none" stroke="#b08d57" stroke-width="1.1" opacity=".75"/>`)
  let soundings = ''
  for (let i = 0; i < 90; i++) {
    const [x, y] = [((i * 137.5) % WIDTH) + 8, ((i * 71.3) % TALL) + 8]
    if (height(x, y) < 0.36) soundings += `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}">${Math.max(2, Math.round((0.6 - height(x, y)) * 46))}</text>`
  }
  const grid = [150, 450, 750, 1050].map((x) => `<path d="M${x} 0V${TALL}"/>`).join('') + [105, 315].map((y) => `<path d="M0 ${y}H${WIDTH}"/>`).join('')
  return `<svg viewBox="0 0 ${WIDTH} ${TALL}" preserveAspectRatio="xMidYMid slice"><rect width="${WIDTH}" height="${TALL}" fill="#ddeeee"/>${sea.join('')}<g stroke="#2f7f86" stroke-width=".7" opacity=".35">${grid}</g><path d="${land}" fill="#f3e6c8" stroke="#5d5136" stroke-width="1.6"/>${hills.join('')}<g font-size="11" font-family="Georgia,serif" font-style="italic" fill="#33777d" opacity=".8">${soundings}</g><g transform="translate(706 196)"><circle r="6" fill="#d2552f"/><circle r="13" fill="none" stroke="#d2552f" stroke-width="1.6"/></g></svg>`
}

/** Lines of a tide coming in. */
function tideLines(): string {
  const lines = Array.from({ length: 26 }, (_, i) => {
    const y = 40 + i * 15
    let d = ''
    for (let x = 0; x <= WIDTH; x += 12) d += `${x ? 'L' : 'M'}${x} ${(y + Math.sin(x / 90 + i * 0.45) * (3 + i * 0.75) + Math.sin(x / 37 - i * 0.8) * (1 + i * 0.16)).toFixed(1)}`
    return `<path d="${d}" opacity="${(0.25 + i * 0.028).toFixed(2)}"/>`
  })
  return `<svg viewBox="0 0 ${WIDTH} ${TALL}" preserveAspectRatio="xMidYMid slice"><rect width="${WIDTH}" height="${TALL}" fill="#e3edf4"/><circle cx="880" cy="96" r="46" fill="#f2b872"/><g fill="none" stroke="#1f567c" stroke-width="2.2">${lines.join('')}</g></svg>`
}

/** The world as an old globe's gores. */
function goreMap(): string {
  const gores = Array.from({ length: 12 }, (_, i) => {
    const x = 60 + i * 98
    return `<path d="M${x} 20Q${x + 49} 210 ${x} 400Q${x - 49} 210 ${x} 20Z" fill="${i % 2 ? '#f7eedd' : '#efe2c8'}"/><path d="M${x} 20V400" opacity=".4"/>`
  })
  const bands = [90, 150, 210, 270, 330].map((y) => `<path d="M0 ${y}H${WIDTH}" opacity="${y === 210 ? 0.9 : 0.35}"/>`)
  return `<svg viewBox="0 0 ${WIDTH} ${TALL}" preserveAspectRatio="xMidYMid slice"><rect width="${WIDTH}" height="${TALL}" fill="#e6d6b8"/><g stroke="#7d5a37" stroke-width="1.5">${gores.join('')}${bands.join('')}</g></svg>`
}

interface Article {
  path: string
  title: string
  by: string
  icon: string
  art: () => string
  text: string[]
}

export const ARTICLES: Article[] = [
  {
    path: '/island',
    title: 'The island nobody charts',
    by: 'Mara Ellis',
    icon: '#1f6f76',
    art: islandChart,
    text: [
      'The ferry leaves before the fog does. By the time the harbour lights fade, the island is only a darker line on the water, and the crew have stopped pretending to look at the charts.',
      'Nobody lives on the northern shore now. The old weather station still reports every hour, sending wind speed and pressure to a mainland office that was closed years ago.',
      'We walked its length in an afternoon, counting birds and failing to agree on the number. The keeper’s logbook, still on its hook by the door, ends mid-sentence in 1987.',
      'On the way back the skipper pointed out where the charts and the coast part ways: a reef the survey missed, and a bay that is deeper than anyone wrote down.',
      'It is a small error, and it has stood for ninety years. Correcting it takes one boat, two calm days and somebody who minds enough to go.'
    ]
  },
  {
    path: '/tides',
    title: 'Reading the tides',
    by: 'Jon Abara',
    icon: '#2a5f8f',
    art: tideLines,
    text: [
      'A tide table is a promise made a year ahead. It knows the moon exactly and the wind not at all, which is why every harbour keeps a painted post as well.',
      'Read the post first. If the water stands above the line for this hour, there is weather behind it, and the ebb will run late and hard.',
      'The best readers we met never looked at a clock. They looked at the weed on the steps, and at which boats had swung.'
    ]
  },
  {
    path: '/maps',
    title: 'A short history of maps',
    by: 'Ines Kovar',
    icon: '#a5702c',
    art: goreMap,
    text: [
      'Every map leaves something out. The first ones left out nearly everything, and were trusted all the same.',
      'Printers once cut the world into twelve paper gores, so that it could be pasted onto a ball. The seams never quite met, and nobody minded.',
      'What changed was not the drawing but the measuring: a clock that kept time at sea turned guesses into lines.'
    ]
  }
]

function articlePage(article: Article): string {
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${article.icon}"/><path d="M8 21c4-9 5 3 9-5s4 1 7-6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${article.title}</title><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<style>
@font-face{font-family:Newsreader;src:url(/serif.woff2) format("woff2");font-weight:200 800}
html{scrollbar-width:none}
body{margin:0;background:#fffdf9;color:#22282b;font:20px/1.62 Newsreader,Georgia,serif}
header{display:flex;justify-content:space-between;align-items:center;padding:16px 40px;font-size:17px}
header b{font-size:23px;font-weight:600;letter-spacing:-.02em}
header nav{display:flex;gap:28px;color:#5b6468}
svg{display:block;width:100%;height:340px}
main{max-width:660px;margin:0 auto;padding:36px 32px 120px}
h1{margin:0;font-size:52px;line-height:1.06;font-weight:500;letter-spacing:-.025em}
.by{margin:14px 0 30px;color:#6d767a;font-size:17px}
p{margin:0 0 1.05em}
</style>
<header><b>Field Notes</b><nav><span>Coasts</span><span>Weather</span><span>Archive</span></nav></header>
${article.art()}
<main><h1>${article.title}</h1><p class="by">${article.by}</p>${article.text.map((text) => `<p>${text}</p>`).join('')}</main></html>`
}

// ---- The browser itself.

export interface Showcase {
  h: Harness
  mock: AiMock
  folder: string
  /** The address of an article, as the address bar shows it. */
  url: (path: string) => string
  main: <T>(fn: (g: any, arg: any) => T, arg?: unknown) => Promise<T>
  /** The whole window as it looks now, at twice its size. */
  snap: (file: string) => void
  close: () => Promise<void>
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** SCB_SERIF is a woff2 for the sample articles, such as Newsreader's from Fontsource; without one they use Georgia. */
async function serveArticles(): Promise<{ server: Server; port: number }> {
  const dir = mkdtempSync(join(tmpdir(), 'scb-cert-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${HOST}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' })
  const serif = process.env.SCB_SERIF && existsSync(process.env.SCB_SERIF) ? readFileSync(process.env.SCB_SERIF) : null
  const server = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (req, res) => {
    if (req.url === '/serif.woff2' && serif) {
      res.writeHead(200, { 'content-type': 'font/woff2' }).end(serif)
      return
    }
    const article = ARTICLES.find((a) => a.path === req.url)
    res.writeHead(article ? 200 : 404, { 'content-type': 'text/html' }).end(article ? articlePage(article) : 'Not found')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { server, port: (server.address() as AddressInfo).port }
}

/** Places to connect to, each with how long it takes to answer. */
const PLACES = [
  { name: 'Sydney', host: 'sydney.vpn.example', at: '127.0.0.21', ms: 12 },
  { name: 'Tokyo', host: 'tokyo.vpn.example', at: '127.0.0.22', ms: 97 },
  { name: 'Toronto', host: 'toronto.vpn.example', at: '127.0.0.23', ms: 204 },
  { name: 'Frankfurt', host: 'frankfurt.vpn.example', at: '127.0.0.24', ms: 268 }
]
export const VPN_LINKS = PLACES.map((place) => `socks5://${place.host}:1080#${place.name}`).join('\n')

/** A SOCKS5 server for each place, which answers every request with the empty page scTerra checks a connection with. */
async function servePlaces(): Promise<SocketServer[]> {
  return Promise.all(
    PLACES.map(async ({ at, ms }) => {
      const server = createSocketServer((socket) => {
        let stage = 0
        socket.on('error', () => undefined)
        socket.on('data', () => {
          stage++
          if (stage === 1) socket.write(Buffer.from([5, 0]))
          else if (stage === 2) socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
          else setTimeout(() => socket.writable && socket.write('HTTP/1.1 204 No Content\r\nContent-Length: 0\r\n\r\n'), ms)
        })
      })
      await new Promise<void>((r) => server.listen(1080, at, r))
      return server
    })
  )
}

/** A project for Terra Code, with one bug in it. */
function codeProject(): string {
  const folder = join(mkdtempSync(join(tmpdir(), 'scb-show-')), 'field-notes')
  mkdirSync(join(folder, 'src'), { recursive: true })
  writeFileSync(join(folder, 'README.md'), '# Field notes\n\nReadings from the coastal weather stations.\n')
  writeFileSync(join(folder, 'src/stations.js'), `/** Reads one line from a station: its name, wind speed and pressure. */
export function parseReading(line) {
  const [station, wind, pressure] = line.split(',')
  return {
    station,
    wind: Number(wind),
    pressure: Number(pressure)
  }
}
`)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', ...args], { cwd: folder, stdio: 'ignore' })
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'Read the stations')
  return folder
}

/** A desktop entry, so the assistant can ask to open Writer. It stops at the question, so nothing starts. */
function writerEntry(home: string) {
  const dir = join(home, 'applications')
  mkdirSync(dir, { recursive: true })
  const run = join(home, 'writer')
  writeFileSync(run, '#!/bin/sh\n')
  chmodSync(run, 0o755)
  writeFileSync(join(dir, 'libreoffice-writer.desktop'), `[Desktop Entry]\nType=Application\nName=LibreOffice Writer\nExec=${run}\nCategories=Office;WordProcessor;\n`)
}

const DAY = 24 * 60 * 60 * 1000

/** `vpn` starts the places to connect to, which only one showcase at a time can. */
export async function openShowcase({ theme = 'light', vpn = false }: { theme?: 'light' | 'dark'; vpn?: boolean } = {}): Promise<Showcase> {
  const mock = await startAiMock()
  mock.capabilities = { tools: true, vision: true }
  mock.toolText = ''
  const { server, port } = await serveArticles()
  const places = vpn ? await servePlaces() : []
  const profile = newProfile()
  const data = join(profile, 'data-home')
  writerEntry(data)
  const h = await launch(profile, ['--force-device-scale-factor=2', `--host-resolver-rules=${[`MAP ${HOST}:443 127.0.0.1:${port}`, ...PLACES.map((place) => `MAP ${place.host} ${place.at}`)].join(',')}`, '--ignore-certificate-errors', '--hide-scrollbars'], { SCTERRA_AI_URL: `${mock.url}/v1`, XDG_DATA_HOME: data })
  const main = <T,>(fn: (g: any, arg: any) => T, arg?: unknown): Promise<T> =>
    h.app.evaluate((_, [source, value]) => eval(source as string)(globalThis, value), [fn.toString(), arg] as const) as Promise<T>

  await h.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!
    window.setBounds({ x: 0, y: 0, width: 1440, height: 900 })
  })
  // scTerra's own checks look the names up through Node rather than Chromium.
  await main(
    (_g, places: { host: string; at: string }[]) => {
      const dns = (process as unknown as { getBuiltinModule(name: string): any }).getBuiltinModule('dns')
      const lookup = dns.lookup
      dns.lookup = (host: string, options: any, done: any) => {
        const place = places.find((one) => one.host === host)
        const [settings, reply] = typeof options === 'function' ? [{}, options] : [options ?? {}, done]
        if (!place) return lookup(host, options, done)
        setImmediate(() => (settings.all ? reply(null, [{ address: place.at, family: 4 }]) : reply(null, place.at, 4)))
      }
    },
    PLACES
  )
  const folder = codeProject()
  await setSetting(h, { theme, tabLayout: 'vertical', saveChats: true, coderFolder: folder, coderMode: 'edits', coderNotify: false })
  await h.chrome.evaluate(() => window.scb.invoke('ai:enable-hosted'))
  await main((g) => g.scbCore.services.settings.allowApps())

  // Briefs, and a fortnight of focus sessions.
  await main(
    (g, { now, day }) => {
      const { kv } = g.scbCore.services
      const sources = [
        { n: 1, title: 'Tide gauges and the week at sea', url: 'https://oceans.example/gauges' },
        { n: 2, title: 'A seamount back on the charts', url: 'https://survey.example/seamount' },
        { n: 3, title: 'Open ocean data, one year on', url: 'https://data.example/ocean' }
      ]
      kv.set('briefs:issues', [
        {
          id: 'i1', scheduleId: 's1', title: 'Ocean science this week', topic: 'Ocean science', length: 'short', createdAt: new Date(now).setHours(8, 0, 0, 0), unseen: false, sources,
          text: '- A new tide gauge record, published this week, extends one harbour’s sea level history back by **four decades** [1].\n- A survey ship mapped a seamount that was missing from the charts, rising about **1,900 metres** from the sea floor [2].\n- Both teams have made their data public, so the charts and the record can be checked by anyone [3].'
        }
      ])
      kv.set('study:subjects', [{ id: 'write', name: 'Writing', hue: 190 }, { id: 'read', name: 'Reading', hue: 260 }, { id: 'code', name: 'Code', hue: 30 }])
      const midnight = new Date(now)
      midnight.setHours(0, 0, 0, 0)
      const sessions: unknown[] = []
      const minutes = [55, 80, 35, 95, 70, 0, 60, 105, 50, 75, 90, 40, 65, 85]
      minutes.forEach((m, i) => {
        if (!m) return
        const start = midnight.getTime() - (i + 1) * day + 9 * 3600_000
        sessions.push({ id: `a${i}`, subjectId: ['write', 'read', 'code'][i % 3], start, end: start + m * 60_000 })
      })
      kv.set('study:sessions', sessions)
    },
    { now: Date.now(), day: DAY }
  )

  return {
    h,
    mock,
    folder,
    url: (path) => `https://${HOST}${path}`,
    main,
    snap: (file) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', '2880x1800', '-i', `${process.env.DISPLAY}+0,0`, '-frames:v', '1', '-compression_level', '1', file]),
    close: async () => {
      await h.close().catch(() => undefined)
      server.closeAllConnections()
      server.close()
      for (const place of places) place.close()
      mock.server.closeAllConnections()
      mock.server.close()
      await wait(100)
    }
  }
}
