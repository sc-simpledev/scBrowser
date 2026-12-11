import { describe, expect, it } from 'vitest'
import { fitOnScreen, fitsOn, keepOnScreen } from './windowBounds'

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

describe('fitOnScreen', () => {
  // A 1080p laptop at 150 % scaling, with the taskbar: what Windows gives a window, in its own units.
  const small = { x: 0, y: 0, width: 1280, height: 688 }

  it('makes scTerra’s first size fit a small screen, so no button is past its edge', () => {
    expect(fitsOn(1320, 860, small)).toBe(false)
    expect(fitOnScreen({ width: 1320, height: 860 }, [small], small)).toEqual({ width: 1280, height: 688 })
    expect(fitOnScreen({ width: 1320, height: 860 }, [laptop], laptop)).toEqual({ width: 1320, height: 860 })
  })

  it('moves a window back inside the screen it’s mostly on, at a size that fits', () => {
    expect(fitOnScreen({ x: 400, y: 300, width: 1320, height: 860 }, [small], small)).toEqual({ x: 0, y: 0, width: 1280, height: 688 })
    expect(fitOnScreen({ x: 100, y: 50, width: 900, height: 600 }, [small], small)).toEqual({ x: 100, y: 50, width: 900, height: 600 })
    expect(fitOnScreen({ x: 1000, y: 300, width: 900, height: 600 }, [small], small)).toEqual({ x: 380, y: 88, width: 900, height: 600 })
  })

  it('keeps a window on the second screen there', () => {
    expect(fitOnScreen({ x: 3000, y: 100, width: 1320, height: 860 }, [laptop, monitor], laptop)).toEqual({ x: 3000, y: 100, width: 1320, height: 860 })
    expect(fitOnScreen({ x: 4000, y: 900, width: 1320, height: 860 }, [laptop, monitor], laptop)).toEqual({ x: 3160, y: 540, width: 1320, height: 860 })
  })
})
