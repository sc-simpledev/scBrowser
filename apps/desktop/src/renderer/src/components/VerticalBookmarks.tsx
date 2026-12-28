import { ChevronRight, Folder, FolderOpen, Globe } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isNewTabUrl, type BarItem, type Bookmark, type BookmarkGroup } from '@scbrowser/shared'
import { cx } from '@scbrowser/ui'
import { useApp } from '../state/app'
import { useLinkDrag } from '../state/linkDrag'
import { useActiveTab } from '../state/tabs'
import { FolderName } from './FolderName'
import { useBookmarkDrag, useBookmarkDrops } from './useBookmarkDrops'

type Drops = ReturnType<typeof useBookmarkDrops>

const FOLD_KEY = 'scb-side-bookmarks-folded'

const byPosition = <T extends { position: number }>(items: T[]) => [...items].sort((a, b) => a.position - b.position)

function open(url: string, tabId: number | undefined) {
  if (tabId !== undefined) void window.scb.invoke('tabs:navigate', tabId, url)
}

function Icon({ bookmark, size }: { bookmark: Bookmark; size: number }) {
  return bookmark.icon ? (
    <img src={bookmark.icon} alt="" draggable={false} className="shrink-0 object-contain" style={{ width: size, height: size }} />
  ) : (
    <Globe aria-hidden size={size} className="shrink-0 text-ink-2" />
  )
}

/** A square for each loose bookmark, four to a row, like Arc's and Dia's favourites. */
function Tile({ bookmark, tabId, active, drops }: { bookmark: Bookmark; tabId: number | undefined; active: boolean; drops: Drops }) {
  const item: BarItem = { kind: 'bookmark', id: bookmark.id }
  return (
    <button
      type="button"
      {...drops.item(item)}
      title={bookmark.title || bookmark.url}
      aria-label={bookmark.title || bookmark.url}
      onClick={() => open(bookmark.url, tabId)}
      onAuxClick={(e) => e.button === 1 && void window.scb.invoke('tabs:open-in-background', bookmark.url)}
      onContextMenu={() => void window.scb.invoke('bookmarks:context-menu', bookmark.id)}
      className={cx(
        'grid h-10 min-w-0 place-items-center rounded-md transition-colors',
        active ? 'sc-open' : 'bg-tile hover:bg-soft-hover',
        drops.mark(item)
      )}
    >
      <Icon bookmark={bookmark} size={16} />
    </button>
  )
}

function Row({ bookmark, depth, tabId, drops }: { bookmark: Bookmark; depth: number; tabId: number | undefined; drops: Drops }) {
  const item: BarItem = { kind: 'bookmark', id: bookmark.id }
  return (
    <button
      type="button"
      data-row=""
      {...drops.item(item)}
      title={bookmark.url}
      onClick={() => open(bookmark.url, tabId)}
      onAuxClick={(e) => e.button === 1 && void window.scb.invoke('tabs:open-in-background', bookmark.url)}
      onContextMenu={() => void window.scb.invoke('bookmarks:context-menu', bookmark.id)}
      className={cx('flex h-9 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-md pr-2 text-left text-ink-nav transition-colors hover:bg-hover', drops.mark(item))}
      style={{ paddingLeft: 10 + depth * 16 }}
    >
      <span className="grid size-5 shrink-0 place-items-center">
        <Icon bookmark={bookmark} size={14} />
      </span>
      <span className="truncate">{bookmark.title || bookmark.url}</span>
    </button>
  )
}

function FolderRow({ group, depth, groups, bookmarks, tabId, drops }: { group: BookmarkGroup; depth: number; groups: BookmarkGroup[]; bookmarks: Bookmark[]; tabId: number | undefined; drops: Drops }) {
  const [open, setOpen] = useState(false)
  const item: BarItem = { kind: 'group', id: group.id }
  const naming = useBookmarkDrag((s) => s.naming === group.id)
  const children = byPosition(groups.filter((child) => child.parentId === group.id))
  const inside = byPosition(bookmarks.filter((bookmark) => bookmark.groupId === group.id))
  return (
    <>
      {naming ? <FolderName group={group} className="h-9 w-full text-md" /> : <button
        type="button"
        data-row=""
        {...drops.item(item)}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onContextMenu={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect()
          void window.scb.invoke('bookmarks:group-menu', group.id, left, bottom).then((picked) => picked === 'rename' && useBookmarkDrag.setState({ naming: group.id }))
        }}
        className={cx('group flex h-9 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-md pr-2 text-left text-ink-nav transition-colors hover:bg-hover', drops.mark(item))}
        style={{ paddingLeft: 10 + depth * 16 }}
      >
        <span className="grid size-5 shrink-0 place-items-center">
          {open ? <FolderOpen aria-hidden size={18} /> : <Folder aria-hidden size={18} />}
        </span>
        <span className="min-w-0 truncate">{group.name}</span>
        <ChevronRight aria-hidden size={14} className={cx('shrink-0 text-ink-2 transition-transform duration-(--sc-duration-fast)', open && 'rotate-90')} />
      </button>}
      {open && (
        <div role="group" aria-label={group.name} className="flex flex-col">
          {children.map((child) => (
            <FolderRow key={child.id} group={child} depth={depth + 1} groups={groups} bookmarks={bookmarks} tabId={tabId} drops={drops} />
          ))}
          {inside.map((bookmark) => (
            <Row key={bookmark.id} bookmark={bookmark} depth={depth + 1} tabId={tabId} drops={drops} />
          ))}
          {children.length + inside.length === 0 && (
            <span className="h-8 truncate text-xs leading-8 text-ink-2" style={{ paddingLeft: 40 + depth * 16 }}>
              Empty
            </span>
          )}
        </div>
      )}
    </>
  )
}

/** Whether bookmarks go down the side, and whether they show on the page in view. */
export function useVerticalBookmarks(): boolean {
  const layout = useApp((s) => s.settings.bookmarksLayout)
  const mode = useApp((s) => s.settings.bookmarksBar)
  const tab = useActiveTab()
  // Put away, they still come out for a link dragged over from the page.
  const linkOver = useLinkDrag((s) => s.over)
  if (layout !== 'vertical') return false
  return linkOver || mode === 'always' || (mode === 'new-tab' ? !!tab && isNewTabUrl(tab.url) : !!tab?.url.startsWith('sc://bookmarks'))
}

/**
 * Bookmarks down the side: loose ones as a grid of icons, then folders that open in place.
 * `rail` is the narrow sidebar, which only has room for the icons. `named` has the room for a row each, with its name.
 */
export function VerticalBookmarks({ rail = false, alone = false, named = false }: { rail?: boolean; alone?: boolean; named?: boolean }) {
  const bookmarks = useApp((s) => s.bookmarks)
  const groups = useApp((s) => s.bookmarkGroups)
  const tab = useActiveTab()
  const linkOver = useLinkDrag((s) => s.over)
  const tiles = useBookmarkDrops(true)
  const rows = useBookmarkDrops(false)
  const loose = byPosition(bookmarks.filter((bookmark) => bookmark.groupId === null))
  const folders = byPosition(groups.filter((group) => group.parentId === null))
  const host = (url: string) => (URL.canParse(url) ? new URL(url).host : url)
  const activeHost = tab ? host(tab.url) : ''
  // Folded or not is this window's own choice, kept for next time.
  const [wasFolded, setFoldedState] = useState(() => localStorage.getItem(FOLD_KEY) === '1')
  // By itself there's no heading to unfold it with.
  const folded = wasFolded && !alone
  const setFolded = (next: boolean) => {
    setFoldedState(next)
    localStorage.setItem(FOLD_KEY, next ? '1' : '0')
  }
  useEffect(() => {
    const onStorage = (event: StorageEvent) => event.key === FOLD_KEY && setFoldedState(event.newValue === '1')
    addEventListener('storage', onStorage)
    return () => removeEventListener('storage', onStorage)
  }, [])

  if (rail) {
    if (loose.length === 0 && !linkOver) return null
    return (
      <nav aria-label="Bookmarks" {...rows.rest} className={cx('flex min-h-9 shrink-0 flex-col items-center gap-1 rounded-md pb-1', linkOver && 'bg-accent-soft')}>
        {loose.slice(0, 8).map((bookmark) => (
          <button
            key={bookmark.id}
            type="button"
            {...rows.item({ kind: 'bookmark', id: bookmark.id })}
            title={bookmark.title || bookmark.url}
            aria-label={bookmark.title || bookmark.url}
            onClick={() => open(bookmark.url, tab?.id)}
            className={cx('grid size-9 place-items-center rounded-md hover:bg-hover', rows.mark({ kind: 'bookmark', id: bookmark.id }))}
          >
            <Icon bookmark={bookmark} size={16} />
          </button>
        ))}
      </nav>
    )
  }

  return (
    <nav
      aria-label="Bookmarks"
      {...rows.rest}
      className={cx('sc-scroll-quiet flex flex-col gap-1 overflow-y-auto rounded-md', alone ? 'min-h-0 flex-1' : 'max-h-[45%] shrink-0 pb-1', rows.overRest && 'outline-2 -outline-offset-2 outline-accent')}
    >
      {/* A heading that folds the section away, so bookmarks don't push the tabs down when they aren't wanted. */}
      {!alone && (
        <button type="button" aria-expanded={!folded} onClick={() => setFolded(!folded)} className="group flex h-7.5 shrink-0 items-center gap-1 rounded-sm px-2.5 text-left text-xs text-ink-2 transition-colors hover:bg-hover">
          <span className="min-w-0 flex-1 truncate">Bookmarks</span>
          <ChevronRight aria-hidden size={14} className={cx('shrink-0 opacity-0 transition-[transform,opacity] duration-(--sc-duration-fast) group-hover:opacity-100 group-focus-visible:opacity-100', !folded && 'rotate-90')} />
        </button>
      )}
      {!folded && bookmarks.length === 0 && groups.length === 0 && <p className="px-2.5 py-1 text-xs text-ink-2">{linkOver ? 'Drop the link here to bookmark it' : 'Press Ctrl D to bookmark a page'}</p>}
      {!folded && !named && loose.length > 0 && (
        <div className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5 pb-1">
          {loose.map((bookmark) => (
            <Tile key={bookmark.id} bookmark={bookmark} tabId={tab?.id} active={host(bookmark.url) === activeHost} drops={tiles} />
          ))}
        </div>
      )}
      {!folded &&
        folders.map((group) => (
          <FolderRow key={group.id} group={group} depth={0} groups={groups} bookmarks={bookmarks} tabId={tab?.id} drops={rows} />
        ))}
      {!folded && named && loose.map((bookmark) => <Row key={bookmark.id} bookmark={bookmark} depth={0} tabId={tab?.id} drops={rows} />)}
    </nav>
  )
}

/** With tabs along the top, bookmarks down the side get a column of their own. */
export function BookmarksSidebar() {
  return (
    <aside data-chrome-left aria-label="Bookmarks sidebar" className="flex w-60 shrink-0 flex-col gap-1 px-2 pt-0.5 pb-2">
      <VerticalBookmarks alone />
    </aside>
  )
}
