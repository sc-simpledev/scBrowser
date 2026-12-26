import { describe, expect, it } from 'vitest'
import { splitBriefEdit } from '../briefs'

describe('a change asked for in a brief’s chat', () => {
  it('splits what was said from the rewritten brief', () => {
    expect(splitBriefEdit('Made it shorter.\n<revised-brief>\n- One [1].\n</revised-brief>')).toEqual({ answer: 'Made it shorter.', revised: '- One [1].' })
  })

  it('leaves a plain answer alone', () => {
    expect(splitBriefEdit('  It was on Tuesday [2].  ')).toEqual({ answer: 'It was on Tuesday [2].', revised: null })
  })

  it('takes a brief cut off before its closing tag, and says something when nothing else was', () => {
    expect(splitBriefEdit('<revised-brief>\n- One [1].')).toEqual({ answer: 'Changed the brief.', revised: '- One [1].' })
  })

  it('takes an empty rewrite as no change', () => {
    expect(splitBriefEdit('Sure.\n<revised-brief>\n</revised-brief>').revised).toBeNull()
  })
})

describe('What’s New for 1.1.1', () => {
  it('leads the list, with the briefs reader and the permission picker, ahead of 1.1.0', async () => {
    const { WHATS_NEW } = await import('../updates')
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.1')
    expect(at).toBeGreaterThanOrEqual(0)
    expect(WHATS_NEW[at]!.items.some((item) => item.includes('Briefs open on a screen of their own'))).toBe(true)
    expect(WHATS_NEW[at]!.items.some((item) => item.includes('Ask first, Auto-edit'))).toBe(true)
    expect(WHATS_NEW[at]!.items.some((item) => item.includes('--admin-rights on'))).toBe(true)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.0')
  })
})
