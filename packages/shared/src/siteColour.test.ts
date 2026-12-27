import { describe, expect, it } from 'vitest'
import { isSiteShade, shadeOf, shadeOfIcon } from './siteColour'

const near = (hue: number, wanted: number) => Math.abs(((hue - wanted + 540) % 360) - 180) < 4

describe('a site’s colour', () => {
  it('is the hue of what it asks for, never stronger than scTerra’s own accents', () => {
    const red = shadeOf('#ff0000')!
    expect(near(red.hue, 29)).toBe(true)
    expect(red.chroma).toBe(0.13)
    expect(near(shadeOf('#1b7479')!.hue, 200)).toBe(true)
    // Pale and dark ones are told by hue alone.
    expect(near(shadeOf('#cfe2ff')!.hue, shadeOf('#0b2a6b')!.hue)).toBe(true)
  })

  it('is none for black, white, grey, see-through or nonsense', () => {
    for (const colour of ['#000000', '#ffffff', '#1e2327', '#808080', '#ff000010', 'red', '', null, undefined]) expect(shadeOf(colour), String(colour)).toBeNull()
  })
})

describe('a site’s icon', () => {
  const pixels = (...runs: [number, [number, number, number, number]][]) => runs.flatMap(([count, colour]) => Array.from({ length: count }, () => colour).flat())

  it('gives its main colour, whatever white or see-through is round it', () => {
    const shade = shadeOfIcon(pixels([100, [0, 0, 0, 0]], [80, [255, 255, 255, 255]], [60, [255, 0, 51, 255]], [10, [0, 90, 255, 255]]))!
    expect(near(shade.hue, 25)).toBe(true)
  })

  it('has none where the colour is only a dot, or there’s nothing', () => {
    expect(shadeOfIcon(pixels([200, [40, 40, 40, 255]], [5, [255, 0, 0, 255]]))).toBeNull()
    expect(shadeOfIcon(pixels([200, [0, 0, 0, 0]]))).toBeNull()
    expect(shadeOfIcon([])).toBeNull()
  })

  it('counts a hue that falls between two as one', () => {
    // Either side of the join at 30 degrees.
    const shade = shadeOfIcon(pixels([50, [230, 40, 30, 255]], [50, [240, 60, 20, 255]], [60, [30, 60, 240, 255]]))!
    expect(near(shade.hue, 32)).toBe(true)
  })
})

it('takes only what it could have worked out', () => {
  expect(isSiteShade({ hue: 200, chroma: 0.1 })).toBe(true)
  for (const wrong of [null, {}, { hue: 400, chroma: 0.1 }, { hue: 1, chroma: 2 }, { hue: '1', chroma: 0.1 }, { hue: Number.NaN, chroma: 0.1 }]) expect(isSiteShade(wrong)).toBe(false)
})
