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
  const area = hasPlace ? (screens.toSorted((a, b) => overlap(b, bounds as Rectangle) - overlap(a, bounds as Rectangle))[0] ?? primary) : primary
  const width = Math.min(bounds.width ?? area.width, area.width)
  const height = Math.min(bounds.height ?? area.height, area.height)
  if (!hasPlace) return { width, height }
  const x = Math.min(Math.max(bounds.x!, area.x), area.x + area.width - width)
  const y = Math.min(Math.max(bounds.y!, area.y), area.y + area.height - height)
  return { x, y, width, height }
}

const overlap = (a: Rectangle, b: Rectangle) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
