import { existsSync, renameSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'

/**
 * Ordered schema migrations. Never edit a shipped entry — append a new one. The index
 * (+1) is stored in `PRAGMA user_version`.
 */
const MIGRATIONS: string[] = [
  `CREATE TABLE history (
     url TEXT PRIMARY KEY,
     title TEXT NOT NULL DEFAULT '',
     visit_count INTEGER NOT NULL DEFAULT 0,
     last_visit INTEGER NOT NULL
   );
   CREATE INDEX history_last_visit ON history (last_visit DESC);`,
  `CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE bookmarks (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     url TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL
   );
   CREATE TABLE downloads (
     id TEXT PRIMARY KEY,
     url TEXT NOT NULL,
     filename TEXT NOT NULL,
     path TEXT NOT NULL,
     received_bytes INTEGER NOT NULL,
     total_bytes INTEGER NOT NULL,
     state TEXT NOT NULL,
     started_at INTEGER NOT NULL
   );
   CREATE TABLE permissions (
     origin TEXT NOT NULL,
     permission TEXT NOT NULL,
     allowed INTEGER NOT NULL,
     PRIMARY KEY (origin, permission)
   );`,
  `CREATE TABLE chats (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     turns TEXT NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX chats_updated_at ON chats (updated_at DESC);`,
  `CREATE TABLE bookmark_groups (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     position INTEGER NOT NULL
   );
   ALTER TABLE bookmarks ADD COLUMN group_id INTEGER REFERENCES bookmark_groups (id) ON DELETE SET NULL;
   ALTER TABLE bookmarks ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
   UPDATE bookmarks SET position = id;`,
  `CREATE TABLE site_icons (host TEXT PRIMARY KEY, icon TEXT NOT NULL);`,
  `ALTER TABLE bookmark_groups ADD COLUMN parent_id INTEGER REFERENCES bookmark_groups (id) ON DELETE SET NULL;`
]

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    migrate(db)
    // Read whole, as damage in what's needed before the first window would otherwise only show then.
    db.exec('SELECT count(length(value)) FROM kv; SELECT count(length(path)) FROM downloads; SELECT count(length(title)) FROM bookmarks;')
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

/** SQLite's codes for a file that's damaged, or that isn't a database at all. */
const DAMAGED = new Set([11, 26])
const isDamaged = (error: unknown) => DAMAGED.has(((error as { errcode?: number } | null)?.errcode ?? 0) & 0xff)

/**
 * Opens a profile's database. One damaged by a power cut or a failing disk is put aside, and what can
 * still be read of it goes into a new one: left as it was, scTerra ran with no window and nothing to
 * say why, at every start. `damaged` is where the old file is now, or null if all was well.
 */
export function openProfileDatabase(path: string, now = new Date()): { db: DatabaseSync; damaged: string | null } {
  try {
    return { db: openDatabase(path), damaged: null }
  } catch (error) {
    if (!isDamaged(error)) throw error
    const damaged = path.replace(/(\.db)?$/, `-damaged-${now.toISOString().slice(0, 19).replace(/\D/g, '')}.db`)
    for (const part of ['', '-wal', '-shm']) if (existsSync(path + part)) renameSync(path + part, damaged + part)
    const db = openDatabase(path)
    salvage(damaged, db)
    return { db, damaged }
  }
}

/** Copies every row that can still be read, from both ends of each table towards the damage. */
function salvage(from: string, db: DatabaseSync): void {
  const old = new DatabaseSync(from)
  db.exec('PRAGMA foreign_keys = OFF')
  const tables = db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[]
  for (const { name } of tables) {
    const known = new Set((db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((column) => column.name))
    for (const order of ['ASC', 'DESC']) {
      db.exec('BEGIN')
      try {
        let columns: string[] = []
        let insert: StatementSync | undefined
        for (const row of old.prepare(`SELECT * FROM ${name} ORDER BY rowid ${order}`).iterate() as Iterable<Record<string, SQLInputValue>>) {
          if (!insert) {
            columns = Object.keys(row).filter((column) => known.has(column))
            insert = db.prepare(`INSERT OR IGNORE INTO ${name} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
          }
          insert.run(...columns.map((column) => row[column]!))
        }
      } catch {
        // This is as far as it can be read from this end.
      }
      db.exec('COMMIT')
    }
  }
  // What was in a folder that's gone moves out to the bar, where it can be seen.
  db.exec(`UPDATE bookmarks SET group_id = NULL WHERE group_id NOT IN (SELECT id FROM bookmark_groups);
    UPDATE bookmark_groups SET parent_id = NULL WHERE parent_id NOT IN (SELECT id FROM bookmark_groups);
    PRAGMA foreign_keys = ON;`)
  old.close()
}

export function migrate(db: DatabaseSync): void {
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[i]!)
      db.exec(`PRAGMA user_version = ${i + 1}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
