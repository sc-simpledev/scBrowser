import { randomUUID } from 'node:crypto'
import type { Session } from 'electron'

/*
 * A harmless answer in place of something blocked (an empty script that still has the names a site
 * calls), so the site carries on. Electron refuses to redirect a request to a data: address
 * (ERR_UNSAFE_REDIRECT), so these have an address scheme of their own, which main registers as one
 * a page's own policy (CSP) lets through.
 */
export const STAND_IN_SCHEME = 'sc-stand-in'

export interface StandIn {
  contentType: string
  body: string
}

/** Long enough for a slow page to follow the redirect and for a player to ask for the rest of its film. */
const LASTS_MS = 60_000
const MOST = 500

/** Things a page can carry on without get nothing at all: a socket, a report, a font. */
const KINDS = new Set(['script', 'image', 'stylesheet', 'xhr', 'media', 'subFrame', 'object', 'other'])

/**
 * Each has an address nobody could guess, for a minute: a lasting one would tell sites which
 * browser this is, and let two of them know the same person.
 */
export class StandIns {
  private readonly ready = new Map<string, { standIn: StandIn; until: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  /** Where to send a blocked request instead, or null if it should only be stopped. */
  addressFor(standIn: StandIn, resourceType: string): string | null {
    if (!KINDS.has(resourceType)) return null
    const now = this.now()
    for (const [id, { until }] of this.ready) {
      if (until > now && this.ready.size < MOST) break
      this.ready.delete(id)
    }
    const id = randomUUID()
    this.ready.set(id, { standIn, until: now + LASTS_MS })
    return `${STAND_IN_SCHEME}://${id}/`
  }

  answer(request: Pick<Request, 'url' | 'headers'>): Response {
    const found = URL.canParse(request.url) ? this.ready.get(new URL(request.url).hostname) : undefined
    if (!found || found.until <= this.now()) return new Response(null, { status: 404 })
    const { contentType, body } = found.standIn
    const [type = 'text/plain'] = contentType.split(';')
    return new Response(contentType.includes(';base64') ? Buffer.from(body, 'base64') : body, {
      headers: {
        'content-type': type,
        'cache-control': 'no-store',
        // The page asked another site, which would have had to allow it.
        'access-control-allow-origin': request.headers.get('origin') ?? '*',
        'access-control-allow-credentials': 'true'
      }
    })
  }

  attach(session: Session): void {
    session.protocol.handle(STAND_IN_SCHEME, (request) => this.answer(request))
  }
}
