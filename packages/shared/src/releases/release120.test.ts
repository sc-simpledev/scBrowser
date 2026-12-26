import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

/** By number, as newer versions go above it. */
const at = WHATS_NEW.findIndex((release) => release.version === '1.2.0')

describe('1.2.0', () => {
  it('has What’s New before 1.1.7: 1.1.8 was never published, so its notes are part of these', () => {
    expect(at).toBeGreaterThanOrEqual(0)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.7')
  })

  it('says what the new look, the pages and the assistant changed', () => {
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['A new look, everywhere', 'bigger text', 'accent colour', 'new sidebar', 'AI setup', 'Focus stats', 'newest message', 'asks first']) expect(all).toContain(said)
  })

  it('says what Act on page can now do, and the fixes', () => {
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['real mouse', 'real keyboard', 'web components', 'up to 30 steps', 'while it’s working', 'login’s note', 'moved or linked', 'instead of your question', 'close the whole browser', 'AppImage', 'Stop', 'couldn’t be sent']) expect(all).toContain(said)
  })

  it('describes no look that went before it was published', () => {
    expect(WHATS_NEW[at]!.items.join(' ')).not.toMatch(/rounded card|headed scAI|buttons with words/)
  })
})
