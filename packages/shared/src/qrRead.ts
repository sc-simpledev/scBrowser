import { isTypedAppUrl, appScheme } from './url'

/** What a QR code in a picture says. Anyone can print one, so none of it is to be trusted. */
export type QrFinding =
  /** `url` is written as the browser would send it, so letters that only look like others show as `xn--`. */
  | { kind: 'web'; url: string; host: string; notes: QrNote[] }
  | { kind: 'app'; url: string; scheme: string }
  | { kind: 'wifi'; name: string; password: string | null }
  | { kind: 'text'; text: string }

/** Why an address deserves a second look. */
export type QrNote = 'alphabet' | 'sign-in' | 'insecure'

export const QR_NOTES: Record<QrNote, string> = {
  alphabet: 'The site’s name has letters from another alphabet, which can look like a site you know.',
  'sign-in': 'The part before the @ isn’t the site. It can be made to look like one.',
  insecure: 'The connection isn’t secure (http).'
}

/** The most a QR code can hold is 7,089 digits. */
const MAX_TEXT = 8000

/** Marks nobody sees, which can turn words round on the screen or hide what's between them. Line ends and tabs stay. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

/** `WIFI:T:WPA;S:Name;P:pass\;word;;`, where a backslash keeps the next letter as it is. */
function wifiOf(text: string): QrFinding | null {
  const fields = new Map([...text.slice('WIFI:'.length).matchAll(/([A-Z]+):((?:\\.|[^\\;])*);/gi)].map(([, name, value]) => [name!.toUpperCase(), value!.replace(/\\(.)/g, '$1')]))
  const name = fields.get('S')
  if (!name) return null
  const open = /^nopass$/i.test(fields.get('T') ?? '')
  return { kind: 'wifi', name, password: open ? null : fields.get('P') || null }
}

/** What a code's words are, and so what may be done with them. Null when there are none. */
export function readQrText(raw: string): QrFinding | null {
  const text = raw.slice(0, MAX_TEXT).replace(UNSEEN, '').trim()
  if (!text) return null
  const address = /^www\.[^\s/?#]+\.[a-z]{2,}(?:[/?#:]\S*)?$/i.test(text) ? `https://${text}` : text
  if (/^https?:\/\/\S+$/i.test(address) && URL.canParse(address)) {
    const { href, hostname, protocol, username, password, host } = new URL(address)
    const notes: QrNote[] = [...(/(^|\.)xn--/.test(hostname) ? (['alphabet'] as const) : []), ...(username || password ? (['sign-in'] as const) : []), ...(protocol === 'http:' ? (['insecure'] as const) : [])]
    return { kind: 'web', url: href, host, notes }
  }
  if (/^WIFI:/i.test(text)) return wifiOf(text) ?? { kind: 'text', text }
  // Many makers leave the spaces in a subject or a number as they were typed.
  const link = /^(mailto|sms|tel):/i.test(text) ? text.replaceAll(' ', '%20') : text
  if (isTypedAppUrl(link)) return { kind: 'app', url: link, scheme: appScheme(link)! }
  return { kind: 'text', text }
}

/** What Copy takes. */
export const qrCopyText = (finding: QrFinding): string | null => (finding.kind === 'wifi' ? finding.password : finding.kind === 'text' ? finding.text : finding.url)

/** A picture in a page that someone clicked, as the page's preload sees it. */
export interface PictureSpot {
  /** Where it was clicked, in the frame's own pixels. */
  at: { x: number; y: number }
  /** The same place on the screen, as the frame was told of it: main can't see presses inside another site's frame. */
  screen: { x: number; y: number }
  /** The part of the picture that shows, in the same. */
  box: { x: number; y: number; width: number; height: number }
}

/** Smaller than this there's no reading a code, whatever it is. */
const MIN_SIDE = 40

/** Reads what a page's preload says, or null if it isn't a picture that could hold a code. */
export function pictureSpot(value: unknown): PictureSpot | null {
  if (!value || typeof value !== 'object') return null
  const { at, screen, box } = value as { at?: Record<string, unknown>; screen?: Record<string, unknown>; box?: Record<string, unknown> }
  const numbers = [at?.x, at?.y, box?.x, box?.y, box?.width, box?.height, screen?.x, screen?.y]
  if (!numbers.every((one): one is number => typeof one === 'number' && Number.isFinite(one) && Math.abs(one) < 100_000)) return null
  const [x, y, left, top, width, height, screenX, screenY] = numbers as [number, number, number, number, number, number, number, number]
  return width >= MIN_SIDE && height >= MIN_SIDE ? { at: { x, y }, screen: { x: screenX, y: screenY }, box: { x: left, y: top, width, height } } : null
}
