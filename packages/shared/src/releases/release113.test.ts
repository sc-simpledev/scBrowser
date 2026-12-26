import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from '../updates'

describe('What’s New for 1.1.3', () => {
  it('follows 1.1.4, with files in the chat, documents, temporary chats, apps on by default and the fixes', () => {
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.3')
    expect(WHATS_NEW[at - 1]!.version).toBe('1.1.4')
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['pick a folder', 'Undo', 'Attach documents', 'Temporary chats', 'Branch into a new chat', 'saved as a Word document', 'on by default', 'XWayland', '--admin-rights']) expect(all).toContain(said)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.2')
  })
})
