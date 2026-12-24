import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { chatFlags, CHAT_FLAGS_KEY, designsOf, forgetChat, listedChats, setDesign } from './savedChats'
import { ChatsRepo } from './storage/chats'
import { migrate } from './storage/database'
import { KeyValueRepo } from './storage/kv'

let chats: ChatsRepo
let kv: KeyValueRepo
beforeEach(() => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  chats = new ChatsRepo(db)
  kv = new KeyValueRepo(db)
  chats.save('a', [{ role: 'user', content: 'What is a heron?' }], 1)
  chats.save('b', [{ role: 'user', content: 'Old question' }], 2)
})

describe('saved chats, as the assistant page and the side panel both list them', () => {
  it('goes by the name the person gave, and says what’s archived', () => {
    kv.set(CHAT_FLAGS_KEY, { a: { name: 'Herons', pinned: true }, b: { archived: true } })
    expect(listedChats(chats, kv)).toEqual([
      { id: 'b', title: 'Old question', updatedAt: 2, archived: true },
      { id: 'a', title: 'Herons', name: 'Herons', updatedAt: 1, pinned: true }
    ])
  })

  it('deletes what’s kept beside a chat with it, and nothing of the others’', () => {
    kv.set(CHAT_FLAGS_KEY, { a: { name: 'Herons' }, b: { archived: true } })
    setDesign(kv, 'a', 'Report', 'clean')
    setDesign(kv, 'b', 'Report', 'clean')
    const folders: [string, string | null][] = []
    forgetChat('a', { chats, kv, cowork: { rememberForChat: (id, folder) => void folders.push([id, folder]) } })
    expect(listedChats(chats, kv).map((chat) => chat.id)).toEqual(['b'])
    expect(chatFlags(kv)).toEqual({ b: { archived: true } })
    expect(designsOf(kv, 'a')).toEqual({})
    expect(designsOf(kv, 'b')).toEqual({ Report: 'clean' })
    expect(folders).toEqual([['a', null]])
  })
})
