import { session, type Session } from 'electron'
import { belongsToSite, CONTAINERS, containerPartition } from '@scbrowser/shared'
import type { HistoryRepo } from './storage/history'
import type { PermissionsRepo } from './storage/permissions'

/** Every session a site's data can be in: the main one and each container's. */
export const siteSessions = (): Session[] => [session.defaultSession, ...CONTAINERS.map((container) => session.fromPartition(containerPartition(container.id)))]

/** An IP address, which has no "www." form. */
const isAddress = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')

/**
 * The usual addresses of a site, plus any seen in history, as storage is kept by exact origin.
 * Only ones that parse: Electron throws on an origin it can't read, such as `www.` before an IP.
 */
export function originsFor(base: string, seen: string[]): string[] {
  const hosts = isAddress(base) ? [base] : [base, `www.${base}`]
  return [...new Set([...hosts.flatMap((host) => [`https://${host}`, `http://${host}`]), ...seen])].filter((origin) => URL.canParse(origin) && new URL(origin).origin === origin)
}

/** Cookies, storage, caches and service workers, for the site and its subdomains. */
export async function clearSiteStorage(target: Session, base: string, seenOrigins: string[]): Promise<void> {
  const cookies = await target.cookies.get({}).catch(() => [])
  await Promise.all(
    cookies
      .filter((cookie) => belongsToSite(cookie.domain ?? '', base))
      .map((cookie) => {
        const domain = (cookie.domain ?? '').replace(/^\./, '')
        return target.cookies.remove(`${cookie.secure ? 'https' : 'http'}://${domain}${cookie.path ?? '/'}`, cookie.name).catch(() => undefined)
      })
  )
  // Through a promise, so an origin Electron refuses (it throws at once) can't stop the rest of the forgetting.
  await Promise.resolve()
    .then(() => target.clearData({ dataTypes: ['localStorage', 'indexedDB', 'serviceWorkers', 'cache', 'fileSystems', 'webSQL', 'backgroundFetch'], origins: originsFor(base, seenOrigins) }))
    .catch(() => undefined)
}

/** What this computer remembers about a site, apart from the bookmarks and passwords the person kept on purpose. */
export async function forgetSite(base: string, { history, permissions }: { history: HistoryRepo; permissions: PermissionsRepo }): Promise<void> {
  const origins = history.forgetSite(base)
  for (const { origin, permission } of permissions.list()) {
    if (URL.canParse(origin) && belongsToSite(new URL(origin).hostname, base)) permissions.revoke(origin, permission)
  }
  await Promise.all(siteSessions().map((target) => clearSiteStorage(target, base, origins)))
}
