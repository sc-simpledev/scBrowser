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
