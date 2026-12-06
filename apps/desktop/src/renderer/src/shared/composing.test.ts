import type { KeyboardEvent } from 'react'
import { describe, expect, it } from 'vitest'
import { isComposing } from './composing'

const press = (isComposing: boolean, keyCode: number) => ({ key: 'Enter', keyCode, nativeEvent: { isComposing } }) as unknown as KeyboardEvent

describe('isComposing', () => {
  it('leaves keys that an input method is using to it', () => {
    expect(isComposing(press(true, 13))).toBe(true)
    expect(isComposing(press(false, 229))).toBe(true)
    expect(isComposing(press(false, 13))).toBe(false)
  })
})
