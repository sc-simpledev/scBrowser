import { describe, expect, it } from 'vitest'
import { keepOnScreen } from './windowBounds'

const laptop = { x: 0, y: 0, width: 1920, height: 1040 }
const monitor = { x: 1920, y: 0, width: 2560, height: 1400 }

describe('keepOnScreen', () => {
  it('keeps a window that is still on a screen, even partly', () => {
    const bounds = { x: 2100, y: 100, width: 1320, height: 860 }
    expect(keepOnScreen(bounds, [laptop, monitor])).toEqual(bounds)
    expect(keepOnScreen({ x: 1800, y: 200, width: 1320, height: 860 }, [laptop])).toEqual({ x: 1800, y: 200, width: 1320, height: 860 })
  })

  it('lets the system place a window whose screen was unplugged, at a size that fits', () => {
    expect(keepOnScreen({ x: 2100, y: 100, width: 2400, height: 1300 }, [laptop])).toEqual({ width: 1920, height: 1040 })
  })

  it('moves a window whose top edge is out of reach', () => {
    expect(keepOnScreen({ x: 100, y: -500, width: 1320, height: 860 }, [laptop])).toEqual({ width: 1320, height: 860 })
  })

  it('drops bounds that make no sense', () => {
    expect(keepOnScreen(undefined, [laptop])).toBeUndefined()
    expect(keepOnScreen({ x: 0, y: 0, width: Number.NaN, height: 800 }, [laptop])).toBeUndefined()
    expect(keepOnScreen({ x: 0, y: 0, width: 0, height: 800 }, [laptop])).toBeUndefined()
  })
})
