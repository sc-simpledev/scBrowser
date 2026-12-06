import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from './updates'

describe('What’s New for 1.0.5', () => {
  it('comes first, with the installer', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.0.5')
    expect(WHATS_NEW[0]!.items.some((item) => item.includes('~/Applications'))).toBe(true)
  })
})
