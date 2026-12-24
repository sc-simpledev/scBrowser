import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { folderItems, type BarItem, type Bookmark, type BookmarkDrop, type BookmarkGroup, type BookmarkPlace } from '@scbrowser/shared'

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : '')

interface Row {
  id: number
  url: string
  title: string
  created_at: number
  group_id: number | null
  position: number
}

export class BookmarksRepo {
  private readonly listQuery: StatementSync
  private readonly findQuery: StatementSync
  private readonly insert: StatementSync
  private readonly rename_: StatementSync
  private readonly deleteQuery: StatementSync
  private readonly edit_: StatementSync
  private readonly setGroup_: StatementSync
  private readonly setPosition: StatementSync
  private readonly groupsQuery: StatementSync
  private readonly insertGroup: StatementSync
  private readonly renameGroup_: StatementSync
  private readonly deleteGroup: StatementSync
  private readonly setGroupPosition: StatementSync
  private readonly setParent: StatementSync
  private readonly liftBookmarks: StatementSync
  private readonly liftFolders: StatementSync
  private readonly nextPosition: StatementSync
  private readonly iconsQuery: StatementSync
  private readonly saveIcon: StatementSync

  constructor(private readonly db: DatabaseSync) {
    this.listQuery = db.prepare(`SELECT id, url, title, created_at, group_id, position FROM bookmarks ORDER BY position, id`)
    this.findQuery = db.prepare(`SELECT id FROM bookmarks WHERE url = ?`)
    this.insert = db.prepare(`INSERT INTO bookmarks (url, title, created_at, position) VALUES (?, ?, ?, ?)`)
    this.rename_ = db.prepare(`UPDATE bookmarks SET title = ? WHERE id = ?`)
    this.deleteQuery = db.prepare(`DELETE FROM bookmarks WHERE id = ?`)
    this.edit_ = db.prepare(`UPDATE bookmarks SET title = ?, url = ? WHERE id = ?`)
    this.setGroup_ = db.prepare(`UPDATE bookmarks SET group_id = ?, position = ? WHERE id = ?`)
    this.setPosition = db.prepare(`UPDATE bookmarks SET position = ? WHERE id = ?`)
    this.groupsQuery = db.prepare(`SELECT id, name, position, parent_id AS parentId FROM bookmark_groups ORDER BY position, id`)
    this.insertGroup = db.prepare(`INSERT INTO bookmark_groups (name, position, parent_id) VALUES (?, ?, ?)`)
    this.renameGroup_ = db.prepare(`UPDATE bookmark_groups SET name = ? WHERE id = ?`)
    this.deleteGroup = db.prepare(`DELETE FROM bookmark_groups WHERE id = ?`)
    this.setParent = db.prepare(`UPDATE bookmark_groups SET parent_id = ?, position = ? WHERE id = ?`)
    this.liftBookmarks = db.prepare(`UPDATE bookmarks SET group_id = ? WHERE group_id = ?`)
    this.liftFolders = db.prepare(`UPDATE bookmark_groups SET parent_id = ? WHERE parent_id = ?`)
    this.setGroupPosition = db.prepare(`UPDATE bookmark_groups SET position = ? WHERE id = ?`)
    this.iconsQuery = db.prepare(`SELECT host, icon FROM site_icons`)
    this.saveIcon = db.prepare(`INSERT INTO site_icons (host, icon) VALUES (?, ?) ON CONFLICT (host) DO UPDATE SET icon = excluded.icon`)
    this.nextPosition = db.prepare(
      `SELECT max(coalesce((SELECT max(position) FROM bookmarks), 0), coalesce((SELECT max(position) FROM bookmark_groups), 0)) + 1 AS next`
    )
  }

  list(): Bookmark[] {
    const icons = new Map((this.iconsQuery.all() as unknown as { host: string; icon: string }[]).map(({ host, icon }) => [host, icon]))
    return (this.listQuery.all() as unknown as Row[]).map((row) => ({
      id: row.id,
      url: row.url,
      title: row.title,
      createdAt: row.created_at,
      groupId: row.group_id,
      position: row.position,
      icon: icons.get(hostOf(row.url)) ?? null
    }))
  }

  /** Saved icons for these hosts, with or without `www.`. */
  iconsFor(hosts: string[]): Record<string, string> {
    const wanted = new Set(hosts)
    const found: Record<string, string> = {}
    for (const { host, icon } of this.iconsQuery.all() as unknown as { host: string; icon: string }[]) {
      const bare = host.replace(/^www\./, '')
      if (wanted.has(host)) found[host] = icon
      if (wanted.has(bare)) found[bare] ??= icon
    }
    return found
  }

  setIcon(host: string, icon: string): void {
    this.saveIcon.run(host, icon)
  }

  private next(): number {
    return (this.nextPosition.get() as { next: number }).next
  }

  has(url: string): boolean {
    return this.findQuery.get(url) !== undefined
  }

  groups(): BookmarkGroup[] {
    return this.groupsQuery.all() as unknown as BookmarkGroup[]
  }

  addGroup(name: string, parentId: number | null = null): number {
    return Number(this.insertGroup.run(name, this.next(), parentId).lastInsertRowid)
  }

  /** Moves a folder inside another, or onto the bar with null. A folder can't go inside itself. */
  moveGroup(id: number, parentId: number | null): void {
    const groups = this.groups()
    for (let at = parentId; at !== null; at = groups.find((group) => group.id === at)?.parentId ?? null) {
      if (at === id) return
    }
    this.setParent.run(parentId, this.next(), id)
  }

  renameGroup(id: number, name: string): void {
    this.renameGroup_.run(name, id)
  }

  /** What's inside moves up a level, so deleting a folder never loses a bookmark. */
  removeGroup(id: number): void {
    const parentId = this.groups().find((group) => group.id === id)?.parentId ?? null
    this.liftBookmarks.run(parentId, id)
    this.liftFolders.run(parentId, id)
    this.deleteGroup.run(id)
  }

  /** Throws if another bookmark already has this address. */
  edit(id: number, title: string, url: string): void {
    this.edit_.run(title, url, id)
  }

  setGroup(id: number, groupId: number | null): void {
    this.setGroup_.run(groupId, this.next(), id)
  }

  /**
   * Puts a folder's bookmarks (the bar's, for null) in order once, by name or by when they were
   * added, as a menu item rather than a mode that would fight dragging (1.1.7). Folders inside keep
   * their places: bookmarks and folders share one order, so the bookmarks are sorted into the
   * bookmarks' own places.
   */
  sortGroup(groupId: number | null, by: 'name' | 'date'): void {
    const items = folderItems(this.list(), this.groups(), groupId)
    const name = (bookmark: Bookmark) => bookmark.title.trim() || bookmark.url
    const sorted = items
      .flatMap((entry) => (entry.kind === 'bookmark' ? [entry.item] : []))
      .sort(by === 'name' ? (a, b) => name(a).localeCompare(name(b), undefined, { sensitivity: 'base', numeric: true }) || a.id - b.id : (a, b) => a.createdAt - b.createdAt || a.id - b.id)
    this.arrange(items.map((entry) => (entry.kind === 'group' ? { kind: 'group', id: entry.item.id } : { kind: 'bookmark', id: sorted.shift()!.id })))
  }

  /**
   * Many changes as one: all of them or none. Each on its own is written through to the disk before the
   * next, so bringing in a few thousand bookmarks froze the browser for seconds, or far longer on a slow disk.
   */
  private together<T>(work: () => T): T {
    this.db.exec('BEGIN')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Saves a new order for the bar, or for what's in one group. */
  arrange(items: BarItem[]): void {
    this.together(() => this.order(items))
  }

  private order(items: BarItem[]): void {
    items.forEach(({ kind, id }, position) => (kind === 'group' ? this.setGroupPosition : this.setPosition).run(position, id))
  }

  /** Bookmarks an address, or finds the bookmark that already has it. */
  keep(url: string, title: string, now = Date.now()): number {
    const existing = this.findQuery.get(url) as { id: number } | undefined
    return existing?.id ?? Number(this.insert.run(url, title, now, this.next()).lastInsertRowid)
  }

  /** Something dropped on the bookmarks: a link is kept first. */
  drop(dropped: BookmarkDrop, place: BookmarkPlace): number | null {
    return this.place(dropped.kind === 'link' ? { kind: 'bookmark', id: this.keep(dropped.url, dropped.title) } : dropped, place)
  }

  /**
   * Puts a bookmark or folder where it was dropped. One bookmark on another makes a folder of the
   * two in its place, and that folder's id comes back for it to be named.
   */
  place(moved: BarItem, place: BookmarkPlace): number | null {
    return this.together(() => {
      const bookmarks = this.list()
      const groups = this.groups()
      const known = ({ kind, id }: BarItem) => (kind === 'group' ? groups : bookmarks).some((item) => item.id === id)
      const same = (a: BarItem, b: BarItem) => a.kind === b.kind && a.id === b.id
      if (!known(moved)) return null
      if (place.at === 'on') {
        const target = bookmarks.find((bookmark) => bookmark.id === place.bookmark)
        if (!target || moved.kind !== 'bookmark' || moved.id === target.id) return null
        // Folders sync by name, where two of one name are one folder.
        const taken = new Set(groups.map((group) => group.name))
        let name = 'New folder'
        for (let n = 2; taken.has(name); n++) name = `New folder ${n}`
        const folder = Number(this.insertGroup.run(name, target.position, target.groupId).lastInsertRowid)
        this.setGroup_.run(folder, 0, target.id)
        this.setGroup_.run(folder, 1, moved.id)
        return folder
      }
      if (place.at !== 'end' && (same(moved, place.item) || !known(place.item))) return null
      const parent =
        place.at === 'end'
          ? groups.some((group) => group.id === place.folder) ? place.folder : null
          : place.item.kind === 'group' ? groups.find((group) => group.id === place.item.id)!.parentId : bookmarks.find((bookmark) => bookmark.id === place.item.id)!.groupId
      if (moved.kind === 'bookmark') this.setGroup(moved.id, parent)
      else this.moveGroup(moved.id, parent)
      if (place.at === 'end') return null
      const items: BarItem[] = folderItems(this.list(), this.groups(), parent).map(({ kind, item }) => ({ kind, id: item.id }))
      // A folder dropped beside something inside itself stays where it was.
      if (!items.some((item) => same(item, moved))) return null
      const others = items.filter((item) => !same(item, moved))
      others.splice(others.findIndex((item) => same(item, place.item)) + (place.at === 'after' ? 1 : 0), 0, moved)
      this.order(others)
      return null
    })
  }

  /** Adds the URL, or removes it if it's already bookmarked. */
  toggle(url: string, title: string, now = Date.now()): void {
    const existing = this.findQuery.get(url) as { id: number } | undefined
    if (existing) this.remove(existing.id)
    else this.insert.run(url, title, now, this.next())
  }

  /** Adds bookmarks that aren't already saved and returns how many were new. */
  importMany(items: { url: string; title: string }[], now = Date.now()): number {
    const existing = new Set(this.list().map((b) => b.url))
    return this.together(() => {
      let added = 0
      for (const { url, title } of items) {
        if (existing.has(url)) continue
        existing.add(url)
        this.insert.run(url, title, now, this.next())
        added++
      }
      return added
    })
  }

  /**
   * Puts newly imported bookmarks in their folders, making the folders that aren't there yet.
   * Bookmarks saved before the import keep their place.
   */
  placeImported(items: { url: string; folder?: string[] }[], newUrls: ReadonlySet<string>): void {
    const ids = new Map(this.list().map((bookmark) => [bookmark.url, bookmark.id]))
    const folders = this.groups()
    const folderId = (path: string[]): number | null => {
      let parent: number | null = null
      for (const name of path) {
        const found = folders.find((group) => group.name === name && group.parentId === parent)
        if (found) parent = found.id
        else {
          const id = this.addGroup(name, parent)
          folders.push({ id, name, parentId: parent, position: 0 })
          parent = id
        }
      }
      return parent
    }
    this.together(() => {
      for (const { url, folder } of items) {
        const id = ids.get(url)
        if (id === undefined || !newUrls.has(url) || !folder?.length) continue
        this.setGroup(id, folderId(folder))
      }
    })
  }

  rename(id: number, title: string): void {
    this.rename_.run(title, id)
  }

  remove(id: number): void {
    this.deleteQuery.run(id)
  }
}
