export const NEW_TAB_WIDGETS = [
  { id: 'logo', name: 'scTerra logo' },
  { id: 'greeting', name: 'Greeting' },
  { id: 'clock', name: 'Clock' },
  { id: 'search', name: 'Search' },
  { id: 'ai', name: 'Quick AI' },
  { id: 'media', name: 'Now playing' },
  { id: 'shortcuts', name: 'Shortcuts' },
  { id: 'bookmarks', name: 'Bookmarks' },
  { id: 'notes', name: 'Notes' },
  { id: 'calendar', name: 'Calendar' },
  { id: 'downloads', name: 'Recent downloads' },
  { id: 'reading', name: 'Reading list' },
  { id: 'watching', name: 'Watched pages' },
  { id: 'briefs', name: 'Briefs' },
  { id: 'focus', name: 'Focus timer' },
  { id: 'privacy', name: 'Privacy this week' }
] as const

export type NewTabWidgetId = (typeof NEW_TAB_WIDGETS)[number]['id']

export interface NewTabWidget {
  id: NewTabWidgetId
  size: 'full' | 'half'
  /** Only shown at this time of day. Absent means always. */
  when?: WidgetTime
}

export const WIDGET_TIMES = ['always', 'morning', 'day', 'evening'] as const
export type WidgetTime = (typeof WIDGET_TIMES)[number]
export const WIDGET_TIME_LABELS: Record<WidgetTime, string> = { always: 'Always', morning: 'Mornings', day: 'Daytime', evening: 'Evenings' }

/** Mornings are 5 to 12, daytime 12 to 6 pm, evenings 6 pm to 5 am. */
export function widgetShownAt(when: WidgetTime | undefined, now: Date): boolean {
  const hour = now.getHours()
  if (!when || when === 'always') return true
  if (when === 'morning') return hour >= 5 && hour < 12
  if (when === 'day') return hour >= 12 && hour < 18
  return hour >= 18 || hour < 5
}

export interface NewTabLink {
  title: string
  url: string
}

export interface NewTabConfig {
  /** Only these are shown, in this order. */
  widgets: NewTabWidget[]
  background: 'none' | 'color' | 'image'
  /** `#rrggbb`, for the colour background. */
  color: string
  /** Changes with each new picture, so the old one isn't served from cache. */
  imageVersion: number
  /** How much the background is darkened, as a percentage. */
  dim: number
  /** Blur on the picture, in pixels. */
  blur: number
  clock24: boolean
  clockSeconds: boolean
  /** Whether the screensaver shows the time. It does until it's turned off. */
  screensaverClock?: boolean
  /** Used in the greeting. */
  name: string
  align: 'center' | 'top'
  width: 'narrow' | 'wide'
  links: NewTabLink[]
  /** Fill the shortcuts with the most visited sites. */
  topSites: boolean
  /** Most visited sites the person took off the shortcuts, by address. */
  hiddenSites?: string[]
  notes: string
  /** Now playing shows one tab and folds the rest away from this many on. 0 never folds it. */
  mediaFold: number
}

/** What `mediaFold` can be. */
export const MEDIA_FOLDS = [2, 3, 4, 5, 0] as const

export const MAX_HIDDEN_SITES = 100

export const DEFAULT_NEW_TAB: NewTabConfig = {
  widgets: [
    { id: 'logo', size: 'full' },
    { id: 'search', size: 'full' },
    { id: 'ai', size: 'full' },
    { id: 'media', size: 'full' },
    { id: 'shortcuts', size: 'full' }
  ],
  background: 'none',
  color: '#2f3b45',
  imageVersion: 0,
  dim: 25,
  blur: 0,
  clock24: false,
  clockSeconds: false,
  name: '',
  align: 'center',
  width: 'narrow',
  links: [],
  topSites: true,
  notes: '',
  mediaFold: 3
}

/** The widgets a new tab came with before 1.2.4. */
const WIDGETS_BEFORE_LOGO: NewTabWidgetId[] = ['clock', 'search', 'ai', 'shortcuts']

/**
 * A new tab from before 1.2.4, moved over once. Left as it came, it gets today's widgets: the logo in
 * place of the clock. Any other keeps what it has and gains Now playing, which takes up no room until
 * something plays, under the boxes at the top.
 */
export function moveNewTab(config: NewTabConfig): NewTabConfig {
  const { widgets, clock24, clockSeconds } = config
  if (widgets.some(({ id }) => id === 'media')) return config
  const untouched = !clock24 && !clockSeconds && JSON.stringify(widgets) === JSON.stringify(WIDGETS_BEFORE_LOGO.map((id) => ({ id, size: 'full' })))
  if (untouched) return { ...config, widgets: DEFAULT_NEW_TAB.widgets }
  const under = Math.max(widgets.findIndex(({ id }) => id === 'search'), widgets.findIndex(({ id }) => id === 'ai'))
  const at = under === -1 ? widgets.length : under + 1
  // The screensaver had no time on it while the page had no clock, so it stays that way.
  const plain = config.screensaverClock === undefined && !widgets.some(({ id }) => id === 'clock')
  return { ...config, widgets: [...widgets.slice(0, at), { id: 'media', size: 'full' }, ...widgets.slice(at)], ...(plain ? { screensaverClock: false } : {}) }
}

/** The Screensaver switch at sc://flags. */
export const SCREENSAVER_FLAG = 'screensaver'

export const screensaverHasClock = ({ screensaverClock }: Pick<NewTabConfig, 'screensaverClock'>): boolean => screensaverClock ?? true

export const MAX_NEW_TAB_LINKS = 12
export const MAX_NOTES_LENGTH = 8000
export const MAX_BACKGROUND_BYTES = 25 * 1024 * 1024

const isLink = (value: unknown): value is NewTabLink => {
  const link = value as NewTabLink | null
  return typeof link?.title === 'string' && link.title.length <= 80 && typeof link.url === 'string' && link.url.length <= 2048 && /^https?:\/\//i.test(link.url)
}

const isWidgets = (value: unknown): value is NewTabWidget[] =>
  Array.isArray(value) &&
  new Set(value.map((w: NewTabWidget) => w?.id)).size === value.length &&
  value.every((w: NewTabWidget) => NEW_TAB_WIDGETS.some(({ id }) => id === w?.id) && (w.size === 'full' || w.size === 'half') && (w.when === undefined || (WIDGET_TIMES as readonly unknown[]).includes(w.when)))

const inRange = (value: unknown, max: number) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max

const fields: { [K in keyof NewTabConfig]-?: (value: unknown) => boolean } = {
  widgets: isWidgets,
  background: (v) => v === 'none' || v === 'color' || v === 'image',
  color: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
  imageVersion: (v) => Number.isSafeInteger(v) && (v as number) >= 0,
  dim: (v) => inRange(v, 80),
  blur: (v) => inRange(v, 24),
  clock24: (v) => typeof v === 'boolean',
  clockSeconds: (v) => typeof v === 'boolean',
  screensaverClock: (v) => typeof v === 'boolean',
  name: (v) => typeof v === 'string' && v.length <= 40,
  align: (v) => v === 'center' || v === 'top',
  width: (v) => v === 'narrow' || v === 'wide',
  links: (v) => Array.isArray(v) && v.length <= MAX_NEW_TAB_LINKS && v.every(isLink),
  topSites: (v) => typeof v === 'boolean',
  hiddenSites: (v) => Array.isArray(v) && v.length <= MAX_HIDDEN_SITES && v.every((url) => typeof url === 'string' && url.length <= 2048),
  notes: (v) => typeof v === 'string' && v.length <= MAX_NOTES_LENGTH,
  mediaFold: (v) => (MEDIA_FOLDS as readonly unknown[]).includes(v)
}

/** Fields added in later versions may be missing from stored settings, but none may be wrong. */
export const isNewTabConfig = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  Object.entries(value).every(([key, field]) => Object.hasOwn(fields, key) && fields[key as keyof NewTabConfig](field))

/** The picture's real type, from its first bytes. SVG is left out because it can hold scripts. */
export function imageType(bytes: Uint8Array): string | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(0, 4) === 'GIF8') return 'image/gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return 'image/avif'
  return null
}

/** How bright a `#rrggbb` colour is to the eye, from 0 to 1: what contrast is worked out from. */
function brightness(color: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const part = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** Which of the logo's two sets of colours reads on a `#rrggbb` colour, or null for a middling one neither does (3:1). */
export function logoOn(color: string): 'light' | 'dark' | null {
  const light = brightness(color)
  return light >= 0.54 ? 'light' : light <= 0.26 ? 'dark' : null
}

/** Whether light text reads better than dark on a `#rrggbb` colour. */
export function isDarkColor(color: string): boolean {
  // Where the two tones, `--sc-on-image` and `--sc-on-image-dark`, stand out as much as each other.
  return brightness(color) < 0.19
}
