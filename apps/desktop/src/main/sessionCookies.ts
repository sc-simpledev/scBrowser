import type { Cookie, CookiesSetDetails, Session } from 'electron'

/** How long a kept sign-in lasts without the site renewing it. Chrome keeps them until cleared. */
const KEEP_DAYS = 30
/** News of a cookie going can come a moment after its copy was made. */
const SETTLE_MS = 1000

/**
 * Many sites sign people in with a cookie that has no expiry date, which Chromium throws away when
 * the browser closes. Chrome keeps them when it continues where it left off; Electron has no such
 * thing, so those people had to sign in again at every start. This gives such cookies a date as
 * they're set, so they're saved like any other. The site can still change or remove them.
 */
export function keepSessionCookies(target: Session, enabled: () => boolean): void {
  const { cookies } = target
  /** Cookies a site in a frame keeps apart for each page it's in (`Partitioned`). */
  const apart = new Set<string>()
  /** Copies being made. */
  const making = new Map<string, Promise<void>>()
  // A date in the past takes away the copy alone, where `remove` would take one kept apart as well.
  const drop = (copy: CookiesSetDetails) => cookies.set({ ...copy, expirationDate: 1 }).catch(() => undefined)
  /** What's stored under a copy's name and place now, whichever kind it is. */
  const kept = async (copy: CookiesSetDetails) => {
    const host = new URL(copy.url).hostname
    return (await cookies.get({ url: copy.url, name: copy.name })).filter((one) => one.path === copy.path && (copy.domain ? one.domain === copy.domain : one.domain === host))
  }
  cookies.on('changed', (_event, cookie, cause, removed) => {
    const key = JSON.stringify([cookie.domain, cookie.path, cookie.name])
    const copy = persistent(cookie)
    if (!copy) return
    if (removed) {
      // Taken away by the site (signing out, say) while its copy was on the way, which would bring it back.
      if (cause !== 'overwrite') void making.get(key)?.then(async () => {
        // Only that copy: a site that signs out and in again in one go has a new cookie of the same name by now.
        const there = await kept(copy).catch(() => [])
        if (there.some((one) => !one.session && one.value === copy.value)) await drop(copy)
      })
      return
    }
    if (!cookie.session || apart.has(key) || !enabled()) return
    const made = cookies
      .set(copy)
      .then(async () => {
        // Nothing says whether a cookie is kept apart, but only then is it still there beside the copy. As a
        // copy it would follow the person from site to site, which is what keeping it apart is for.
        const both = await kept(copy)
        if (!both.some((one) => one.session) || !both.some((one) => !one.session)) return
        apart.add(key)
        await drop(copy)
      })
      .catch(() => undefined)
    making.set(key, made)
    setTimeout(() => making.get(key) === made && making.delete(key), SETTLE_MS).unref?.()
  })
}

export function persistent(cookie: Cookie, now = Date.now()): CookiesSetDetails | null {
  const host = cookie.domain?.replace(/^\./, '')
  if (!host) return null
  const scheme = cookie.secure ? 'https' : 'http'
  return {
    url: `${scheme}://${host}${cookie.path ?? '/'}`,
    name: cookie.name,
    value: cookie.value,
    // A host-only cookie set with a domain would start reaching subdomains too.
    ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
    path: cookie.path ?? '/',
    secure: cookie.secure ?? false,
    httpOnly: cookie.httpOnly ?? false,
    ...(cookie.sameSite && cookie.sameSite !== 'unspecified' ? { sameSite: cookie.sameSite } : {}),
    expirationDate: Math.floor(now / 1000) + KEEP_DAYS * 86_400
  }
}
