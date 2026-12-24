import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { CODE_CHAT_PREFIX, shownMessage, type ChatSummary, type SavedChat, type SavedTurn } from '@scbrowser/shared'

const TITLE_LENGTH = 80
/** The most chats listed, and the most a search finds. */
const LIST_LIMIT = 2000
const SEARCH_LIMIT = 200

/** The folder a Terra Code session is saved with: the first thing in its row, ahead of a screen that can be megabytes long. */
function folderIn(head: string | null): string | null {
  const written = head && /^\{"folder":("(?:[^"\\]|\\.)*")/.exec(head)?.[1]
  return written ? (JSON.parse(written) as string) : null
}

/**
 * How a word can stand in a saved chat, for SQL to look for. SQLite's lower() knows only A to Z, so a
 * word with other letters ("привет", "école") is looked for small, with a capital and all in capitals.
 * Saved chats are JSON, which writes quotes and backslashes with a backslash before them: once in a
 * chat, and twice in a Terra Code session, whose screen is JSON kept inside JSON.
 */
function spellings(word: string, escapes: 1 | 2): [string, string, string] {
  const small = word.toLowerCase()
  const written = (text: string) => {
    let saved = text
    for (let time = 0; time < escapes; time++) saved = JSON.stringify(saved).slice(1, -1)
    return saved.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
  }
  const [first = '', ...rest] = small
  return [written(small), written(first.toUpperCase() + rest.join('')), written(small.toUpperCase())]
}
const HOLDS = '(instr(lower(turns), ?1) > 0 OR instr(lower(turns), ?2) > 0 OR instr(lower(turns), ?3) > 0)'

interface Row {
  id: string
  title: string
  updated_at: number
}

/** Assistant chats. Only what was shown in the conversation is kept, never the page text sent with it. */
export class ChatsRepo {
  private readonly upsert: StatementSync
  private readonly listQuery: StatementSync
  private readonly getQuery: StatementSync
  private readonly deleteOne: StatementSync
  private readonly deleteAll: StatementSync
  private readonly codeMatching: StatementSync
  private readonly chatsMatching: StatementSync

  constructor(db: DatabaseSync) {
    this.upsert = db.prepare(`INSERT OR REPLACE INTO chats (id, title, turns, updated_at) VALUES (?, ?, ?, ?)`)
    // Only the start of a Terra Code session is read, for its folder.
    this.listQuery = db.prepare(`SELECT id, title, updated_at, CASE WHEN id LIKE '${CODE_CHAT_PREFIX}%' THEN substr(turns, 1, 9000) END AS head FROM chats ORDER BY updated_at DESC LIMIT ${LIST_LIMIT}`)
    this.getQuery = db.prepare(`SELECT id, title, turns, updated_at FROM chats WHERE id = ?`)
    this.deleteOne = db.prepare(`DELETE FROM chats WHERE id = ?`)
    this.deleteAll = db.prepare(`DELETE FROM chats`)
    // Narrowed by one word in SQL first, so only sessions that might match are read in full.
    this.chatsMatching = db.prepare(`SELECT id, turns FROM chats WHERE id NOT LIKE '${CODE_CHAT_PREFIX}%' AND ${HOLDS} ORDER BY updated_at DESC`)
    this.codeMatching = db.prepare(`SELECT id, title, turns, updated_at FROM chats WHERE id LIKE '${CODE_CHAT_PREFIX}%' AND ${HOLDS} ORDER BY updated_at DESC LIMIT 60`)
  }

  save(id: string, turns: SavedTurn[], now = Date.now()): void {
    // A preset or change request is titled by what the person asked, not its instructions.
    const asked = turns.find((t) => t.role === 'user')?.content
    const first = asked ? shownMessage(asked).replace(/\s+/g, ' ').trim() : 'Chat'
    this.upsert.run(id, first.slice(0, TITLE_LENGTH), JSON.stringify(turns), now)
  }

  /** A Terra Code chat: what its screen showed, and the folder it was working in. */
  saveCode(id: string, title: string, folder: string, data: string, now = Date.now()): void {
    if (!id.startsWith(CODE_CHAT_PREFIX)) throw new Error('Invalid chat')
    const name = title.replace(/\s+/g, ' ').trim().slice(0, TITLE_LENGTH) || 'Code'
    const turns = JSON.stringify({ folder, data })
    // A session that's only looked at is saved again as it was: it keeps its place in the list.
    const saved = this.getQuery.get(id) as (Row & { turns: string }) | undefined
    if (saved?.title === name && saved.turns === turns) return
    this.upsert.run(id, name, turns, now)
  }

  getCode(id: string): { folder: string; data: string } | null {
    if (!id.startsWith(CODE_CHAT_PREFIX)) return null
    const row = this.getQuery.get(id) as (Row & { turns: string }) | undefined
    return row ? (JSON.parse(row.turns) as { folder: string; data: string }) : null
  }

  /** Chats (not Terra Code's) whose messages hold every word of the search, by id, newest first. */
  search(query: string): string[] {
    const words = query.toLowerCase().split(/\s+/).filter((word) => word.length >= 2).slice(0, 8)
    if (words.length === 0) return []
    const longest = [...words].sort((a, b) => b.length - a.length)[0]!
    const found: string[] = []
    for (const row of this.chatsMatching.iterate(...spellings(longest, 1)) as unknown as Iterable<{ id: string; turns: string }>) {
      try {
        const said = (JSON.parse(row.turns) as SavedTurn[]).map((turn) => turn.content).join('\n').toLowerCase()
        if (words.every((word) => said.includes(word))) found.push(row.id)
      } catch {
        continue
      }
      if (found.length === SEARCH_LIMIT) break
    }
    return found
  }

  /** Terra Code sessions whose saved screen holds `word`, in one folder or all, with that screen. */
  codeContaining(word: string, folder: string | null): { id: string; title: string; updatedAt: number; data: string }[] {
    return (this.codeMatching.all(...spellings(word, 2)) as unknown as (Row & { turns: string })[]).flatMap((row) => {
      try {
        const saved = JSON.parse(row.turns) as { folder: string; data: string }
        return folder && saved.folder !== folder ? [] : [{ id: row.id, title: row.title, updatedAt: row.updated_at, data: saved.data }]
      } catch {
        return []
      }
    })
  }

  list(): ChatSummary[] {
    return (this.listQuery.all() as unknown as (Row & { head: string | null })[]).map((row) => {
      const folder = folderIn(row.head)
      return { id: row.id, title: row.title, updatedAt: row.updated_at, ...(folder ? { folder } : {}) }
    })
  }

  get(id: string): SavedChat | null {
    if (id.startsWith(CODE_CHAT_PREFIX)) return null
    const row = this.getQuery.get(id) as (Row & { turns: string }) | undefined
    if (!row) return null
    return { id: row.id, title: row.title, updatedAt: row.updated_at, turns: JSON.parse(row.turns) as SavedTurn[] }
  }

  delete(id: string): void {
    this.deleteOne.run(id)
  }

  clear(): void {
    this.deleteAll.run()
  }
}
