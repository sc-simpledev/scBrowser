import type { KeyboardEvent } from 'react'

/**
 * A key pressed while an input method (Japanese, Chinese, Korean) is still composing belongs to it:
 * Enter picks the characters, the arrows move through its candidates and Escape cancels them. Key
 * handlers leave such presses alone. Chromium marks some of them only with key code 229.
 */
export const isComposing = (event: KeyboardEvent): boolean => event.nativeEvent.isComposing || event.keyCode === 229
