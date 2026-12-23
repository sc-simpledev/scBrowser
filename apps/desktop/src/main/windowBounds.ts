import type { Rectangle } from 'electron'

/** The strip along a window's top that it's dragged by, and how much of it has to be on a screen. */
const STRIP_HEIGHT = 40
const GRIP = { width: 120, height: 16 }

/**
 * Where a window saved last time goes now. A screen unplugged since, or one with a different
 * layout, would leave it somewhere nobody can see or reach, so then only its size is kept, made to
 * fit, and the system places it. Bounds that make no sense are dropped.
 */
export function keepOnScreen(bounds: Rectangle | undefined, screens: Rectangle[]): Partial<Rectangle> | undefined {
  if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) return undefined
  const reachable = screens.some((area) => {
    const width = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    const height = Math.min(bounds.y + STRIP_HEIGHT, area.y + area.height) - Math.max(bounds.y, area.y)
    return width >= Math.min(GRIP.width, bounds.width) && height >= GRIP.height
  })
  if (reachable) return bounds
  const largest = screens.toSorted((a, b) => b.width * b.height - a.width * a.height)[0]
  return largest ? { width: Math.min(bounds.width, largest.width), height: Math.min(bounds.height, largest.height) } : { width: bounds.width, height: bounds.height }
}

/** Where a window would be bigger than its screen allows, as scTerra's first size is on a small laptop at 125 or 150 % scaling. */
export function fitsOn(width: number, height: number, area: Rectangle): boolean {
  return width <= area.width && height <= area.height
}

/**
 * Makes a window no bigger than the screen it's on, and moves it back inside that screen. Without
 * this, a size chosen for a big screen (scTerra's first, a saved one, a new window opened a little
 * down and across) leaves its bottom and right edge, buttons and all, past the screen's edge.
 * Bounds with no place are made to fit the main screen and left for the system to place.
 */
export function fitOnScreen(bounds: Partial<Rectangle>, screens: Rectangle[], primary: Rectangle): Partial<Rectangle> {
  const hasPlace = Number.isFinite(bounds.x) && Number.isFinite(bounds.y)
  const area = hasPlace ? (screenOf(bounds as Rectangle, screens) ?? primary) : primary
  const width = Math.min(bounds.width ?? area.width, area.width)
  const height = Math.min(bounds.height ?? area.height, area.height)
  if (!hasPlace) return { width, height }
  const x = Math.min(Math.max(bounds.x!, area.x), area.x + area.width - width)
  const y = Math.min(Math.max(bounds.y!, area.y), area.y + area.height - height)
  return { x, y, width, height }
}

/** The window's own buttons, at the right end of its top strip, have to be seen this much. */
const BUTTONS = { width: 138, seen: 100 }
/** Windows rounds a window's edges to whole pixels, so a size a little off isn't a wrong one. */
const ROUNDING = 24

/** The screen a window is mostly on. */
const screenOf = (bounds: Rectangle, screens: Rectangle[]) => screens.toSorted((a, b) => overlap(b, bounds) - overlap(a, bounds))[0]

/**
 * The size to give a window again after it opened, or null when it has the one it was asked for.
 * Electron makes a window on the main screen and then moves it, and on a screen with another scale
 * (a laptop at 150 % beside a monitor at 100 %) Windows stretches it on the way: half as big again,
 * with its right side, buttons and all, past the screen's edge. Asked once more, now that it's
 * there, it gets the right size.
 */
export function sizeAgain(now: Rectangle, wanted: Partial<Rectangle>, screens: Rectangle[], primary: Rectangle): Rectangle | null {
  const { width = now.width, height = now.height } = wanted
  if (Math.abs(now.width - width) <= ROUNDING && Math.abs(now.height - height) <= ROUNDING) return null
  return fitOnScreen({ x: wanted.x ?? now.x, y: wanted.y ?? now.y, width, height }, screens, primary) as Rectangle
}

/**
 * Where to put a window whose right end, with its buttons, went out of sight, or null when it's fine.
 * `dragged` is for one the person has just carried to another screen: left half off it, that's where
 * they want it, unless it's too big to be seen whole there. After anything else (a monitor unplugged,
 * the scale turned up, coming back from full size) nobody chose that. Windows holds a window to about
 * the screen's own width, so one it stretched can be past the edge without being too big.
 */
export function backInSight(now: Rectangle, screens: Rectangle[], primary: Rectangle, dragged: boolean): Rectangle | null {
  const buttons = { x: now.x + now.width - BUTTONS.width, y: now.y, width: BUTTONS.width, height: STRIP_HEIGHT }
  const seen = screens.some((area) => overlap(buttons, area) >= BUTTONS.seen * GRIP.height)
  if (seen || (dragged && fitsOn(now.width, now.height, screenOf(now, screens) ?? primary))) return null
  return fitOnScreen(now, screens, primary) as Rectangle
}

/**
 * A window's size as it should be saved. On a scaled screen Windows gives back a few pixels more than
 * was asked for (the rounded-off edges), so saved as it is, a window would grow at every start.
 */
export function withoutGrowth(normal: Rectangle, first: Rectangle, asked: Partial<Rectangle>): Rectangle {
  const extra = (got: number, wanted: number | undefined) => (wanted !== undefined && got > wanted && got - wanted <= ROUNDING ? got - wanted : 0)
  return { ...normal, width: normal.width - extra(first.width, asked.width), height: normal.height - extra(first.height, asked.height) }
}

const overlap = (a: Rectangle, b: Rectangle) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
