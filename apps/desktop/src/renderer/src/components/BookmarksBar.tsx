import { ChevronDown, Ellipsis, Folder, Globe } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { barItems, isNewTabUrl, type BarItem, type Bookmark, type BookmarkGroup } from '@scbrowser/shared'
import { cx, IconButton } from '@scbrowser/ui'
import { useApp } from '../state/app'
import { useLinkDrag } from '../state/linkDrag'
import { useActiveTab } from '../state/tabs'
import { FolderName } from './FolderName'
import { sameItem, useBookmarkDrag, useBookmarkDrops } from './useBookmarkDrops'

const itemClass = 'flex h-7.5 max-w-48 shrink-0 items-center gap-2 rounded-sm px-2 text-xs text-ink-nav transition-colors hover:bg-hover'

/** Room kept at the end of the bar for the button that holds what doesn't fit. */
const MORE_WIDTH = 32

export function BookmarksBar() {
  const mode = useApp((s) => s.settings.bookmarksBar)
  const bookmarks = useApp((s) => s.bookmarks)
  const groups = useApp((s) => s.bookmarkGroups)
  const tab = useActiveTab()
  const drops = useBookmarkDrops(true)
  const naming = useBookmarkDrag((s) => s.naming)
  // Put away or empty, it still comes out for a link dragged up from the page.
  const linkOver = useLinkDrag((s) => s.over)
  const rowRef = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(Infinity)

  // Everything stays laid out, with the extra items invisible, so they can always be measured.
  useLayoutEffect(() => {
    const row = rowRef.current
    if (!row) return
    const measure = () => {
      const children = [...row.children] as HTMLElement[]
      const end = (element: HTMLElement | undefined) => (element ? element.offsetLeft - row.offsetLeft + element.offsetWidth : 0)
      if (end(children.at(-1)) <= row.clientWidth) return setFits(Infinity)
      const count = children.findIndex((child) => end(child) > row.clientWidth - MORE_WIDTH)
      setFits(count === -1 ? children.length : count)
    }
    // Its buttons as well as the bar: another font makes them wider without the bar changing.
    const observer = new ResizeObserver(measure)
    for (const element of [row, ...row.children]) observer.observe(element)
    measure()
    return () => observer.disconnect()
  })

  const visible =
    linkOver || mode === 'always' || (mode === 'new-tab' ? !!tab && isNewTabUrl(tab.url) : !!tab?.url.startsWith('sc://bookmarks'))
  if (!visible) return null

  const items = barItems(bookmarks, groups)

  const hiddenItems = items.slice(fits).map(({ kind, item }) => ({ kind, id: item.id }))
  const overflowed = (item: BarItem) => hiddenItems.some((hidden) => sameItem(hidden, item))

  const bookmarkButton = (bookmark: Bookmark) => {
    const item: BarItem = { kind: 'bookmark', id: bookmark.id }
    return (
      <button
        key={`bookmark-${bookmark.id}`}
        type="button"
        title={bookmark.url}
        {...drops.item(item)}
        onClick={() => tab && void window.scb.invoke('tabs:navigate', tab.id, bookmark.url)}
        onAuxClick={(e) => {
          if (e.button === 1) void window.scb.invoke('tabs:open-in-background', bookmark.url)
        }}
        onContextMenu={() => void window.scb.invoke('bookmarks:context-menu', bookmark.id)}
        className={cx(itemClass, drops.mark(item), overflowed(item) && 'invisible')}
      >
        {bookmark.icon ? (
          <img src={bookmark.icon} alt="" draggable={false} className="size-4 shrink-0 object-contain" />
        ) : (
          <Globe aria-hidden size={14} className="shrink-0 text-ink-2" />
        )}
        <span className="truncate">{bookmark.title || bookmark.url}</span>
      </button>
    )
  }

  const groupButton = (group: BookmarkGroup) => {
    const item: BarItem = { kind: 'group', id: group.id }
    if (naming === group.id) return <FolderName key={`group-${group.id}`} group={group} className="h-7.5 w-36 text-xs -outline-offset-2!" />
    return (
      <button
        key={`group-${group.id}`}
        type="button"
        aria-haspopup="menu"
        {...drops.item(item)}
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect()
          void window.scb.invoke('bookmarks:group-menu', group.id, left, bottom).then((picked) => picked === 'rename' && useBookmarkDrag.setState({ naming: group.id }))
        }}
        className={cx(itemClass, drops.mark(item), overflowed(item) && 'invisible')}
      >
        <Folder aria-hidden size={14} className="shrink-0 text-ink-2" />
        <span className="truncate">{group.name}</span>
        <ChevronDown aria-hidden size={14} className="shrink-0 text-ink-2" />
      </button>
    )
  }

  // No row of its own until there's something to put in it.
  if (items.length === 0 && !linkOver) return null

  return (
    <div role="toolbar" aria-label="Bookmarks" {...drops.rest} className="relative flex h-9 shrink-0 items-center px-1.5 pb-1.5">
      <div ref={rowRef} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
        {items.map((entry) => (entry.kind === 'group' ? groupButton(entry.item) : bookmarkButton(entry.item)))}
        {items.length === 0 && <span className={cx(itemClass, 'max-w-none', drops.overRest ? 'bg-track text-on-accent-soft' : 'bg-accent-soft text-on-accent-soft')}>Drop the link here to bookmark it</span>}
        {/* Where something let go past the last of them goes. */}
        {items.length > 0 && drops.overRest && <span aria-hidden className="h-7.5 w-0.5 shrink-0 bg-accent" />}
      </div>
      {hiddenItems.length > 0 && (
        <IconButton
          size="sm"
          label="More bookmarks"
          className="absolute right-1.5"
          onClick={(e) => {
            const { left, bottom } = e.currentTarget.getBoundingClientRect()
            void window.scb.invoke('bookmarks:overflow-menu', hiddenItems, left, bottom)
          }}
        >
          <Ellipsis size={16} />
        </IconButton>
      )}
    </div>
  )
}
