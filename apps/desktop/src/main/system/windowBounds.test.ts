import { describe, expect, it } from 'vitest'
import { backInSight, fitOnScreen, fitsOn, keepOnScreen, sizeAgain, withoutGrowth } from './windowBounds'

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

describe('sizeAgain', () => {
  const asked = { x: 2000, y: 40, width: 1320, height: 860 }

  it('asks again for the size of a window that was stretched on its way to a screen with another scale', () => {
    // 100 % on the main screen and 150 % on this one: half as big again, so its right side is off the screen.
    expect(sizeAgain({ x: 2000, y: 40, width: 1980, height: 1290 }, asked, [laptop, monitor], laptop)).toEqual(asked)
    // The other way round it's too small.
    expect(sizeAgain({ x: 2000, y: 40, width: 880, height: 573 }, asked, [laptop, monitor], laptop)).toEqual(asked)
  })

  it('leaves a window with the size it asked for, give or take a rounded edge', () => {
    expect(sizeAgain(asked, asked, [laptop, monitor], laptop)).toBeNull()
    // What a real Windows machine gave for 900 × 600 at 125 %.
    expect(sizeAgain({ x: 30, y: 30, width: 902, height: 602 }, { x: 30, y: 30, width: 900, height: 600 }, [laptop], laptop)).toBeNull()
  })

  it('keeps the place the system chose when it was asked for none', () => {
    expect(sizeAgain({ x: 100, y: 60, width: 1980, height: 1290 }, { width: 1320, height: 860 }, [laptop], laptop)).toEqual({ x: 100, y: 60, width: 1320, height: 860 })
  })
})

describe('backInSight', () => {
  const small = { x: 0, y: 0, width: 1280, height: 688 }

  it('brings back a window whose right end went past the edge as the screens changed', () => {
    expect(backInSight({ x: 60, y: 20, width: 1900, height: 1000 }, [small], small, false)).toEqual({ x: 0, y: 0, width: 1280, height: 688 })
    // No bigger than the screen, as Windows sees to, and still past its edge.
    expect(backInSight({ x: 200, y: 20, width: 1280, height: 600 }, [small], small, false)).toEqual({ x: 0, y: 20, width: 1280, height: 600 })
  })

  it('brings back a window left where a screen used to be', () => {
    expect(backInSight({ x: 2100, y: 100, width: 1200, height: 600 }, [small], small, false)).toEqual({ x: 80, y: 88, width: 1200, height: 600 })
  })

  it('leaves one the person carried half off a screen, unless it can’t be seen whole there', () => {
    expect(backInSight({ x: 900, y: 100, width: 900, height: 500 }, [small], small, true)).toBeNull()
    expect(backInSight({ x: 60, y: 20, width: 1900, height: 1000 }, [small], small, true)).toEqual({ x: 0, y: 0, width: 1280, height: 688 })
  })

  it('leaves one whose buttons can be seen: stretched over two screens, taller than its own, or just fine', () => {
    expect(backInSight({ x: 200, y: 40, width: 3600, height: 900 }, [laptop, monitor], laptop, false)).toBeNull()
    expect(backInSight({ x: 0, y: 0, width: 1280, height: 688 }, [small], small, false)).toBeNull()
    expect(backInSight({ x: 10, y: 10, width: 900, height: 900 }, [small], small, false)).toBeNull()
  })
})

describe('withoutGrowth', () => {
  it('saves the size without what the system adds, so a window doesn’t grow at every start', () => {
    // Asked for 900 × 600 at 125 %, Windows says 906 × 605.
    const asked = { x: 30, y: 30, width: 900, height: 600 }
    const first = { x: 30, y: 30, width: 906, height: 605 }
    expect(withoutGrowth(first, first, asked)).toEqual(asked)
    // Made wider since: what the person did stays.
    expect(withoutGrowth({ ...first, width: 1106 }, first, asked)).toEqual({ ...asked, width: 1100 })
  })

  it('changes nothing where the system gave what was asked for, or something else altogether', () => {
    const got = { x: 0, y: 0, width: 1320, height: 860 }
    expect(withoutGrowth(got, got, { width: 1320, height: 860 })).toEqual(got)
    expect(withoutGrowth({ x: 0, y: 0, width: 1920, height: 1040 }, { x: 0, y: 0, width: 1920, height: 1040 }, { width: 1320, height: 860 })).toEqual({ x: 0, y: 0, width: 1920, height: 1040 })
  })
})
