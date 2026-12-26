import { describe, expect, it } from 'vitest'
import { chatMarkdown } from '../chatExport'
import { WHATS_NEW } from '../updates'

describe('a chat saved as Markdown keeps what each reply did in its folder', () => {
  const turns = [
    { role: 'user' as const, content: 'Tidy my notes' },
    {
      role: 'assistant' as const,
      content: 'Done.',
      outputs: {
        folder: { name: 'Notes', path: '/home/me/Notes' },
        undoId: 'abc',
        files: [
          { path: 'summary.md', kind: 'created' as const },
          { path: 'old/todo.txt', kind: 'moved' as const, from: 'todo.txt' },
          { path: 'scratch.txt', kind: 'deleted' as const }
        ]
      }
    }
  ]

  it('lists the files under the reply, in the words the changes card uses', () => {
    const text = chatMarkdown(turns, new Date(2026, 11, 9))
    expect(text).toContain('_In the folder Notes:_\n\n- Made `summary.md`\n- Moved from `todo.txt` to `old/todo.txt`\n- Moved to the bin `scratch.txt`')
    // The folder's full path stays out of a file that may be shared.
    expect(text).not.toContain('/home/me')
  })

  it('says when the reply was put back, and cuts a long list as the card does', () => {
    const many = Array.from({ length: 65 }, (_, index) => ({ path: `f${index}.txt`, kind: 'created' as const }))
    const text = chatMarkdown([turns[0]!, { ...turns[1]!, outputs: { ...turns[1]!.outputs!, undone: true, files: many } }], new Date())
    expect(text).toContain('_In the folder Notes, since put back with Undo:_')
    expect(text).toContain('- Made `f59.txt`\n- and 5 more')
    expect(text).not.toContain('f60.txt')
  })
})

describe('What’s New for 1.1.4', () => {
  it('follows 1.1.5, with the side panel’s thinking and temporary chats, the smaller refinements and the fixes', () => {
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.4')
    expect(WHATS_NEW[at - 1]!.version).toBe('1.1.5')
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['think before it answers', 'Temporary chats in the side panel', 'Show more', 'Esc stops', 'lists the files', 'open an app for you', 'off again after a restart', 'through sync', 'asks first', 'RTF']) expect(all).toContain(said)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.3')
  })
})
