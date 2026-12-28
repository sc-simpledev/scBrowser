import type { KeyValueRepo } from './storage/kv'

/** Zoom kept per site, as `host → factor`; a site at the default zoom has no entry. */
export const ZOOM_KEY = 'site-zoom'

/** The site a zoom is kept for: the host, or the address itself when it has none. */
export const zoomSite = (url: string) => (URL.canParse(url) ? new URL(url).host || url : url)

const saved = (kv: KeyValueRepo): Record<string, number> => {
  const value = kv.get(ZOOM_KEY)
  return value && typeof value === 'object' ? (value as Record<string, number>) : {}
}

/** Every site with its own zoom, as a percentage, by name, for sc://design, under Websites (1.1.7). */
export function zoomedSites(kv: KeyValueRepo): { site: string; percent: number }[] {
  return Object.entries(saved(kv))
    .filter(([, factor]) => typeof factor === 'number' && Number.isFinite(factor))
    .map(([site, factor]) => ({ site, percent: Math.round(factor * 100) }))
    .sort((a, b) => a.site.localeCompare(b.site))
}

/** Puts a site back to the default zoom. */
export function forgetZoom(kv: KeyValueRepo, site: string): void {
  const { [site]: _gone, ...others } = saved(kv)
  kv.set(ZOOM_KEY, others)
}
