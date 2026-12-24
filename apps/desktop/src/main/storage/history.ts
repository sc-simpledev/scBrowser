import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { belongsToSite, type HistoryEntry } from '@scbrowser/shared'

const DAY_MS = 86_400_000
/** Words of a search that count; past a few, the rest say little. */
const MAX_WORDS = 8

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`)

/**
 * SQLite's LIKE ignores case only for A to Z, so a search typed with other letters ("москва",
 * "über") would miss titles that start with a capital. Such searches compare folded text instead,
 * through this function; plain ASCII ones keep the quicker LIKE as it is.
 */
const FOLD = 'sc_fold'
const fold = (value: string) => value.normalize('NFC').toLowerCase()
const needsFold = (text: string) => /[^\x00-\x7f]/.test(text)
/** The title as a search compares it. */
const titleFor = (folded: boolean) => (folded ? `${FOLD}(title)` : 'title')

/** A condition for pages with every one of these words in their title or address, in any order. */
function everyWord(query: string): { key: string; where: string; patterns: string[] } {
  const words = query.split(/\s+/).filter(Boolean).slice(0, MAX_WORDS)
  const matches = words.map((word) => `(url LIKE ? ESCAPE '\\' OR ${titleFor(needsFold(word))} LIKE ? ESCAPE '\\')`)
  return {
    key: words.map((word) => (needsFold(word) ? 'f' : 'l')).join(''),
    where: matches.length > 0 ? `WHERE ${matches.join(' AND ')}` : '',
    patterns: words.flatMap((word) => Array(2).fill(`%${escapeLike(fold(word))}%`) as string[])
  }
}

/** Only real web pages are worth remembering. */
export const isRecordable = (url: string) => /^https?:\/\//i.test(url)

interface Row {
  url: string
  title: string
  visit_count: number
  last_visit: number
}

const toEntry = (row: Row): HistoryEntry => ({
  url: row.url,
  title: row.title,
  visitCount: row.visit_count,
  lastVisit: row.last_visit
})

export class HistoryRepo {
  private readonly upsertVisit: StatementSync
  private readonly setTitle: StatementSync
  /** The lists and searches asked for so far, by how many words they look for and which of those need folding. */
  private readonly lists = new Map<string, StatementSync>()
  private readonly searches = new Map<string, StatementSync>()
  private readonly deleteUrl: StatementSync
  private readonly deleteAll: StatementSync
  private readonly importOne: StatementSync
  private readonly findOne: StatementSync
  private readonly topQuery: StatementSync
  private readonly syncOne: StatementSync
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
    this.importOne = db.prepare(
      `INSERT INTO history (url, title, visit_count, last_visit) VALUES (?, ?, ?, ?) ON CONFLICT (url) DO NOTHING`
    )
    this.findOne = db.prepare(`SELECT url, title, visit_count, last_visit FROM history WHERE url = ?`)
    this.topQuery = db.prepare(`SELECT url, title, visit_count, last_visit FROM history ORDER BY visit_count DESC, last_visit DESC LIMIT ?`)
    this.syncOne = db.prepare(
      `INSERT INTO history (url, title, visit_count, last_visit) VALUES (?, ?, ?, ?)
       ON CONFLICT (url) DO UPDATE SET
         visit_count = max(visit_count, excluded.visit_count),
         last_visit = max(last_visit, excluded.last_visit),
         title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE title END`
    )
    this.upsertVisit = db.prepare(
      `INSERT INTO history (url, title, visit_count, last_visit) VALUES (?, ?, 1, ?)
       ON CONFLICT (url) DO UPDATE SET
         visit_count = visit_count + 1,
         last_visit = excluded.last_visit,
         title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE title END`
    )
    this.setTitle = db.prepare(`UPDATE history SET title = ? WHERE url = ?`)
    db.function(FOLD, { deterministic: true }, (value) => (typeof value === 'string' ? fold(value) : value))
    this.deleteUrl = db.prepare(`DELETE FROM history WHERE url = ?`)
    this.deleteAll = db.prepare(`DELETE FROM history`)
  }

  recordVisit(url: string, title = '', now = Date.now()): void {
    if (isRecordable(url)) this.upsertVisit.run(url, title, now)
  }

  updateTitle(url: string, title: string): void {
    if (isRecordable(url) && title) this.setTitle.run(title, url)
  }

  /** Adds visits from another browser, keeping anything already here. Returns how many were new. */
  importMany(entries: HistoryEntry[]): number {
    let added = 0
    this.db.exec('BEGIN')
    try {
      for (const { url, title, visitCount, lastVisit } of entries) {
        added += Number(this.importOne.run(url, title, visitCount, lastVisit).changes)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return added
  }

  /** Entries matching any term in their title or address, optionally within dates. */
  searchTerms(terms: string[], after: number | null, before: number | null, limit = 100): HistoryEntry[] {
    const matches = terms.map((term) => `(url LIKE ? ESCAPE '\\' OR ${titleFor(needsFold(term))} LIKE ? ESCAPE '\\')`).join(' OR ')
    const patterns = terms.flatMap((term) => {
      const pattern = `%${escapeLike(fold(term))}%`
      return [pattern, pattern]
    })
    const rows = this.db
      .prepare(
        `SELECT url, title, visit_count, last_visit FROM history
         WHERE (${matches}) AND last_visit >= ? AND last_visit < ?
         ORDER BY last_visit DESC LIMIT ?`
      )
      .all(...patterns, after ?? 0, before ?? Number.MAX_SAFE_INTEGER, limit) as unknown as Row[]
    return rows.map(toEntry)
  }

  /** Pages last visited in a stretch of time, oldest first. */
  between(after: number, before: number, limit = 200): HistoryEntry[] {
    const rows = this.db.prepare(`SELECT url, title, visit_count, last_visit FROM history WHERE last_visit >= ? AND last_visit < ? ORDER BY last_visit ASC LIMIT ?`).all(after, before, limit) as unknown as Row[]
    return rows.map(toEntry)
  }

  find(url: string): HistoryEntry | null {
    const row = this.findOne.get(url) as Row | undefined
    return row ? toEntry(row) : null
  }

  /** The most visited sites, for shortcuts. */
  top(limit: number): HistoryEntry[] {
    // SQLite reads a negative LIMIT as no limit at all, which would hand back the whole history.
    return (this.topQuery.all(Math.max(0, limit)) as unknown as Row[]).map(toEntry)
  }

  /** Brings in visits merged from other devices. */
  applySynced(entries: HistoryEntry[]): void {
    this.db.exec('BEGIN')
    try {
      for (const { url, title, visitCount, lastVisit } of entries) this.syncOne.run(url, title, visitCount, lastVisit)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Pages with every one of these words in their title or address, in any order, newest first. */
  list(query: string, limit: number, offset: number): HistoryEntry[] {
    const { key, where, patterns } = everyWord(query)
    let list = this.lists.get(key)
    if (!list) {
      list = this.db.prepare(`SELECT url, title, visit_count, last_visit FROM history ${where} ORDER BY last_visit DESC LIMIT ? OFFSET ?`)
      this.lists.set(key, list)
    }
    return (list.all(...patterns, limit, offset) as unknown as Row[]).map(toEntry)
  }

  delete(url: string): void {
    this.deleteUrl.run(url)
  }

  clear(): void {
    this.deleteAll.run()
  }

  /** Forgets pages last visited at or after this time. Returns how many went. */
  clearSince(since: number): number {
    if (since <= 0) {
      const count = (this.db.prepare(`SELECT count(*) AS n FROM history`).get() as { n: number }).n
      this.deleteAll.run()
      return count
    }
    return Number(this.db.prepare(`DELETE FROM history WHERE last_visit >= ?`).run(since).changes)
  }

  /** Removes every visit to a site and its subdomains. Returns the origins they were on. */
  forgetSite(base: string): string[] {
    const rows = this.db.prepare(`SELECT url FROM history WHERE url LIKE ? ESCAPE '\\'`).all(`%${escapeLike(base)}%`) as unknown as { url: string }[]
    const origins = new Set<string>()
    this.db.exec('BEGIN')
    try {
      for (const { url } of rows) {
        if (!URL.canParse(url) || !belongsToSite(new URL(url).hostname, base)) continue
        origins.add(new URL(url).origin)
        this.deleteUrl.run(url)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return [...origins]
  }

  /**
   * The best pages for what's typed in the address bar, by its words in any order. Ranked by frecency
   * (visits decayed by age in days), with entries whose address, ignoring scheme and "www.", starts
   * with what was typed first.
   */
  search(query: string, limit = 8, now = Date.now()): HistoryEntry[] {
    const { key, where, patterns } = everyWord(query)
    if (!where) return []
    let search = this.searches.get(key)
    if (!search) {
      search = this.db.prepare(
        `WITH candidates AS (
           SELECT *, CASE WHEN substr(bare, 1, 4) = 'www.' THEN substr(bare, 5) ELSE bare END AS address
           FROM (SELECT *, substr(url, instr(url, '://') + 3) AS bare FROM history)
           ${where}
         )
         SELECT url, title, visit_count, last_visit FROM candidates
         ORDER BY (address LIKE ? ESCAPE '\\') DESC,
                  visit_count / (1.0 + (? - last_visit) / ${DAY_MS}.0) DESC
         LIMIT ?`
      )
      this.searches.set(key, search)
    }
    return (search.all(...patterns, `${escapeLike(fold(query.trim()))}%`, now, limit) as unknown as Row[]).map(toEntry)
  }
}
