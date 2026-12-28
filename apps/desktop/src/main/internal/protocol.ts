import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { net, protocol, session } from 'electron'
import { INTERNAL_PAGES } from '@scbrowser/shared'
import { handlePreviews, PREVIEW_SCHEME } from '../pageTools/filePreview'
import { MINI_APP_SCHEME } from '../miniApps'
import { STAND_IN_SCHEME } from '../privacy/standIns'
import { errorPage } from './error'
import { missingPage } from './missing'
import { READER_CSP, readerPage } from './reader'

export const INTERNAL_SCHEME = 'sc'

/** Must run before `app.whenReady()`. */
export function registerInternalScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: INTERNAL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
    // Nothing more than an address of its own: no fetch, no bypassing its policy.
    { scheme: PREVIEW_SCHEME, privileges: { standard: true, secure: true } },
    // A kept mini app: an origin of its own so its storage lasts, and nothing else.
    { scheme: MINI_APP_SCHEME, privileges: { standard: true, secure: true } },
    // What a page gets in place of something blocked, which its own policy would otherwise refuse.
    { scheme: STAND_IN_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true, stream: true } }
  ])
}

const staticPages: Record<string, () => string> = {
  error: errorPage
}

/** Internal pages can never be framed by a website. */
const FRAME_POLICY = "frame-ancestors 'none'"

const isAppPage = (host: string): boolean => host === 'newtab' || host === 'blocked' || host === 'pdf' || host === 'welcome' || host === 'code' || host === 'appearance' || host === 'markup' || (INTERNAL_PAGES as readonly string[]).includes(host)

const FONT_FILE = /^\/assets\/[\w-]+\.woff2$/

/** The React pages share one bundle, served from the build output (or dev server). */
async function serveAppPage(url: URL): Promise<Response> {
  const path = url.pathname === '/' ? '/internal.html' : url.pathname
  const devServer = process.env.ELECTRON_RENDERER_URL
  let response: Response
  if (devServer) {
    response = await net.fetch(`${devServer}${path}${url.search}`)
  } else {
    const root = join(__dirname, '../renderer')
    let decoded: string
    try {
      decoded = decodeURIComponent(path)
    } catch {
      // A badly formed escape (sc://settings/%E0) is simply not a file.
      return new Response('Not found', { status: 404 })
    }
    const file = normalize(join(root, decoded))
    if (!file.startsWith(root + sep)) return new Response('Not found', { status: 404 })
    response = await net.fetch(pathToFileURL(file).toString())
  }
  const headers = new Headers(response.headers)
  headers.set('content-security-policy', FRAME_POLICY)
  return new Response(response.body, { status: response.status, headers })
}

/** A page built here, with no scripts or requests from anywhere else. */
const staticResponse = (html: string, status = 200) =>
  new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; font-src data: 'self'; script-src 'unsafe-inline'; ${FRAME_POLICY}`
    }
  })

/** Serves `sc://<page>` internal pages to tabs in the default session. */
export function handleInternalPages(target = session.defaultSession): void {
  handlePreviews(target)
  target.protocol.handle(INTERNAL_SCHEME, (request) => {
    const url = new URL(request.url)
    if (isAppPage(url.host)) return serveAppPage(url)
    // The fonts from sc://design, for the pages built here: they're the ones built into the app, asked for beside the page.
    if (FONT_FILE.test(url.pathname)) return serveAppPage(url)
    if (url.host === 'reader') {
      const page = readerPage(url.searchParams.get('id'))
      if (!page) return staticResponse(missingPage('article'), 404)
      return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': READER_CSP } })
    }
    // Only the table's own pages: sc://constructor would otherwise find Object's.
    const render = Object.hasOwn(staticPages, url.host) ? staticPages[url.host] : undefined
    // An address that isn't one of scTerra's pages, such as sc://extensions typed from habit.
    if (!render) return staticResponse(missingPage('page'), 404)
    return staticResponse(render())
  })
}
