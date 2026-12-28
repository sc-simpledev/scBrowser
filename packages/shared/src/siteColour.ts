/*
 * Site colours: the browser takes on the colour of the website in front. Only its hue and strength are
 * used, never how light it is, so words stay as readable on it as on scTerra's own colours.
 */

export const SITE_COLOURS = [
  { id: 'off', name: 'Off' },
  { id: 'toolbar', name: 'Toolbar' },
  { id: 'window', name: 'The whole window' }
] as const
export type SiteColours = (typeof SITE_COLOURS)[number]['id']

export interface SiteShade {
  /** In degrees, as in oklch(). */
  hue: number
  chroma: number
}

/** Black, white and grey have a hue only in name. A site in those keeps scTerra's own colours. */
const COLOURED = 0.03
const FAINTEST = 0.06
/** As strong as the strongest accent of scTerra's own. */
const STRONGEST = 0.13

export const isSiteShade = (value: unknown): value is SiteShade => {
  const { hue, chroma } = (value ?? {}) as Partial<SiteShade>
  return typeof hue === 'number' && hue >= 0 && hue <= 360 && typeof chroma === 'number' && chroma >= 0 && chroma <= STRONGEST
}

const linear = (part: number) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)

/** sRGB, each 0 to 255, as a colour's hue and chroma in oklch. */
function oklch(red: number, green: number, blue: number): SiteShade {
  const [r, g, b] = [linear(red / 255), linear(green / 255), linear(blue / 255)]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, chroma: Math.hypot(x, y) }
}

/** The hue and chroma of `#rrggbb`, whatever they are. */
export function hueOf(colour: string): SiteShade {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16))
  return oklch(red!, green!, blue!)
}

const asShade = ({ hue, chroma }: SiteShade): SiteShade | null =>
  chroma < COLOURED ? null : { hue: Math.round(hue * 10) / 10, chroma: Math.round(Math.min(STRONGEST, Math.max(FAINTEST, chroma)) * 1000) / 1000 }

/** The colour a site asks for (`theme-color`), as Electron gives it: `#rrggbb`, or with how solid it is after that. */
export function shadeOf(colour: string | null | undefined): SiteShade | null {
  const parts = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(colour ?? '')?.slice(1).map((part) => Number.parseInt(part ?? 'ff', 16))
  if (!parts || parts[3]! < 128) return null
  return asShade(oklch(parts[0]!, parts[1]!, parts[2]!))
}

const HUES = 24
/** Of an icon's solid part. Less is a detail, such as a small red dot on a grey letter. */
const ENOUGH = 0.08

/** The main colour of a site's icon, from its pixels (red, green, blue, solid), for a site that asks for none. */
export function shadeOfIcon(pixels: ArrayLike<number>): SiteShade | null {
  const found = Array.from({ length: HUES }, () => ({ weight: 0, x: 0, y: 0, count: 0 }))
  let solid = 0
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    if (pixels[at + 3]! < 128) continue
    solid++
    const { hue, chroma } = oklch(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!)
    if (chroma < COLOURED) continue
    const hues = found[Math.floor((hue / 360) * HUES) % HUES]!
    hues.weight += chroma
    hues.count++
    hues.x += chroma * Math.cos((hue * Math.PI) / 180)
    hues.y += chroma * Math.sin((hue * Math.PI) / 180)
  }
  // With its neighbours, as a colour's edge can fall between two.
  const around = found.map((_, at) => [found[(at + HUES - 1) % HUES]!, found[at]!, found[(at + 1) % HUES]!])
  const best = around.reduce((most, one) => (sum(one, 'weight') > sum(most, 'weight') ? one : most))
  const count = sum(best, 'count')
  if (solid === 0 || count / solid < ENOUGH) return null
  return asShade({ hue: ((Math.atan2(sum(best, 'y'), sum(best, 'x')) * 180) / Math.PI + 360) % 360, chroma: sum(best, 'weight') / count })
}

const sum = <K extends string>(rows: Record<K, number>[], key: K) => rows.reduce((total, row) => total + row[key], 0)

/** The colour a page asks for (`theme-color`), and whose page it is: it can still be the last site's when a tab or an address has just changed. */
export interface AskedColour {
  host: string
  colour: string
}
