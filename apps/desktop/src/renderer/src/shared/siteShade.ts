import type { SiteColours, SiteShade } from '@scbrowser/shared'

/** Marks the page with a site's colour, which tokens.css works the shades out from. Null goes back to scTerra's own. */
export function applySiteShade(shade: SiteShade | null, where: Exclude<SiteColours, 'off'>): void {
  const root = document.documentElement
  if (!shade) return void delete root.dataset.siteColour
  root.style.setProperty('--sc-site-hue', String(shade.hue))
  root.style.setProperty('--sc-site-chroma', String(shade.chroma))
  root.dataset.siteColour = where
}
