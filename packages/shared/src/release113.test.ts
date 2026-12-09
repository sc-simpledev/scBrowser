import { describe, expect, it } from 'vitest'
import { WHATS_NEW } from './updates'

describe('What’s New for 1.1.3', () => {
  it('comes first, with files in the chat, documents, temporary chats, apps on by default and the fixes', () => {
    expect(WHATS_NEW[0]!.version).toBe('1.1.3')
    const all = WHATS_NEW[0]!.items.join(' ')
    for (const said of ['pick a folder', 'Undo', 'Attach documents', 'Temporary chats', 'Branch into a new chat', 'saved as a Word document', 'on by default', 'XWayland', '--admin-rights']) expect(all).toContain(said)
    expect(WHATS_NEW[1]!.version).toBe('1.1.2')
  })
})
