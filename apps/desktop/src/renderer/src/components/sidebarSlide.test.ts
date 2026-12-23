import { describe, expect, it } from 'vitest'
import { cssTime, slideAt } from './sidebarSlide'

describe('the sidebar’s slide', () => {
  it('reads the motion tokens as they’re written and as the build writes them', () => {
    expect(['200ms', '.2s', ' 0.2s ', '0ms', '0s', ''].map(cssTime)).toEqual([200, 200, 200, 0, 0, 0])
  })

  it('goes all the way and never past, from wherever it was turned round', () => {
    expect(slideAt(0, 1, 0, 200)).toBe(0)
    expect(slideAt(0, 1, 200, 200)).toBe(1)
    expect(slideAt(0, 1, 500, 200)).toBe(1)
    expect(slideAt(0.4, 0, 0, 80)).toBe(0.4)
    expect(slideAt(0.4, 0, 90, 80)).toBe(0)
    const way = Array.from({ length: 11 }, (_, i) => slideAt(0, 1, i * 20, 200))
    expect(way).toEqual([...way].sort((a, b) => a - b))
  })

  it('is there at once with motion turned off', () => {
    expect(slideAt(0, 1, 0, 0)).toBe(1)
  })
})
