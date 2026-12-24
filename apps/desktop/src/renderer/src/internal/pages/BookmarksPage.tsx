import { ArrowDownAZ, CalendarArrowDown, ChevronRight, Ellipsis, FileDown, FileUp, Folder, FolderInput, FolderPlus, ListChecks, Pencil, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSlashSearch } from '../useSlashSearch'
import { Button, cx, Icon, IconButton, Input, Menu, MenuItem, MenuLabel, MenuSeparator } from '@scbrowser/ui'
import { dropSpot, duplicateBookmarks, folderTree, MAX_LINKS_CHECKED, type BarItem, type Bookmark, type BookmarkDrop, type BookmarkGroup, type BookmarkPlace, type LinkCheck } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { PageActions } from '../PageHeader'
import { EmptyState, NoMatches } from '../EmptyState'
import { ConfirmButton } from '../ConfirmButton'
import { IconTile } from '../IconTile'
import { CARD_ROW, LIST, LIST_LABEL, ON_HOVER, ROW, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { ON_LIT_ROW, RowButtons } from '../RowButtons'
import { SiteTile } from '../SiteTile'
import { isComposing } from '../../shared/composing'
import { hasLink, linkEffect, linkIn } from '../../shared/droppedLinks'

/** An address without the parts everyone knows: the scheme, "www." and a lone trailing slash. */
const shortAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')

const cleanError = (error: Error) => error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

const howMany = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

type Spot = 'before' | 'on' | 'after'

/**
 * Dragging on this page: a row by its link, or a link from another page, which this one can be beside
 * in split view. Rows are links themselves, so what's dropped is read the same way for both.
 */
function useDrops(reload: () => void) {
  const [dragging, setDragging] = useState<number | null>(null)
  const [target, setTarget] = useState<{ item: BarItem; spot: Spot } | 'page' | null>(null)
  /** A folder just made by a drop, which opens with its name to fill in. */
  const [naming, setNaming] = useState<number | null>(null)
  const drop = (data: DataTransfer, place: BookmarkPlace) => {
    const link = dragging === null ? linkIn(data) : null
    const dropped: BookmarkDrop | null = dragging !== null ? { kind: 'bookmark', id: dragging } : link && { kind: 'link', ...link }
    setTarget(null)
    setDragging(null)
    if (!dropped) return
    void api()
      .invoke('bookmarks:drop', dropped, place)
      .then((folder) => {
        setNaming(folder)
        reload()
      })
  }
  const latest = useRef({ drop, own: false })
  latest.current = { drop, own: dragging !== null }
  // Anywhere else on the page is the end of the list, for a link from elsewhere. A row let go there stays where it was.
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (latest.current.own) return setTarget(null)
      if (!hasLink(e.dataTransfer)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = linkEffect(e.dataTransfer!)
      setTarget('page')
    }
    const dropped = (e: DragEvent) => {
      if (latest.current.own || !hasLink(e.dataTransfer)) return
      e.preventDefault()
      latest.current.drop(e.dataTransfer!, { at: 'end', folder: null })
    }
    const left = (e: DragEvent) => e.relatedTarget === null && setTarget(null)
    const ended = () => {
      setTarget(null)
      setDragging(null)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', dropped)
    window.addEventListener('dragleave', left)
    window.addEventListener('dragend', ended)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', dropped)
      window.removeEventListener('dragleave', left)
      window.removeEventListener('dragend', ended)
    }
  }, [])
  const props = (item: BarItem) => {
    const over = (e: React.DragEvent) => {
      if (!hasLink(e.dataTransfer)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = linkEffect(e.dataTransfer)
      if (item.kind === 'bookmark' && item.id === dragging) return setTarget(null)
      const box = e.currentTarget.getBoundingClientRect()
      const along = (e.clientY - box.top) / box.height
      setTarget({ item, spot: item.kind === 'group' ? 'on' : dropSpot(dragging !== null ? 'bookmark' : 'link', 'bookmark', along) })
    }
    return {
      onDragStart: () => item.kind === 'bookmark' && setDragging(item.id),
      onDragEnter: over,
      onDragOver: over,
      onDrop: (e: React.DragEvent) => {
        if (!hasLink(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        const spot = target && target !== 'page' && target.item.kind === item.kind && target.item.id === item.id ? target.spot : null
        if (spot) drop(e.dataTransfer, item.kind === 'group' ? { at: 'end', folder: item.id } : spot === 'on' ? { at: 'on', bookmark: item.id } : { at: spot, item })
      }
    }
  }
  /** Filled for on it, or a line at that side of it. */
  const mark = (item: BarItem) => {
    if (!target || target === 'page' || target.item.kind !== item.kind || target.item.id !== item.id) return undefined
    if (target.spot === 'on') return 'bg-accent-soft outline-2 -outline-offset-2 outline-accent'
    return cx("before:absolute before:inset-x-0 before:h-0.5 before:bg-accent before:content-['']", target.spot === 'before' ? 'before:-top-0.5' : 'before:-bottom-0.5')
  }
  return { props, mark, naming, overPage: target === 'page' }
}

type Drops = ReturnType<typeof useDrops>

function BookmarkRow({ bookmark, groups, path, drops, reload }: { bookmark: Bookmark; groups: BookmarkGroup[]; /** Its folder, shown in search results where folders aren't. */ path?: string; /** Left out in search results, which have no order to change. */ drops?: Drops; reload: () => void }) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const name = bookmark.title || bookmark.url

  if (editing) {
    const save = () =>
      void api()
        .invoke('bookmarks:edit', bookmark.id, title, url)
        .then(() => {
          setEditing(false)
          reload()
        })
        .catch((error: Error) => setProblem(cleanError(error)))
    return (
      <li className="flex flex-col gap-2 rounded-md bg-panel p-2">
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <Input autoFocus aria-label="Bookmark name" className="min-w-40 flex-1" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input aria-label="Bookmark address" aria-invalid={!!problem} className="min-w-40 flex-1" value={url} onChange={(e) => setUrl(e.target.value)} />
          <span className="flex gap-2">
            <Button type="submit">Save</Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </span>
        </form>
        {problem && (
          <p role="alert" className="sc-error mt-0">
            {problem}
          </p>
        )}
      </li>
    )
  }

  const item: BarItem = { kind: 'bookmark', id: bookmark.id }
  return (
    <li className={cx(ROW, drops?.mark(item))} {...drops?.props(item)}>
      <SiteTile name={name} icon={bookmark.icon} />
      <span className={ROW_TEXT}>
        <a href={bookmark.url} className={cx(ROW_LINK, ROW_TITLE)}>
          {name}
        </a>
        <span title={bookmark.url} className={ROW_META}>
          {shortAddress(bookmark.url)}
          {path && <span> · {path}</span>}
        </span>
      </span>
      <RowButtons>
        <IconButton
          size="sm"
          label="Edit"
          onClick={() => {
            setTitle(bookmark.title)
            setUrl(bookmark.url)
            setProblem(null)
            setEditing(true)
          }}
        >
          <Pencil size={14} />
        </IconButton>
        {groups.length > 0 && (
          <Menu
            label={`Move ${name} to a folder`}
            align="end"
            width="w-60"
            trigger={(props) => (
              <IconButton size="sm" label={`Folder for ${name}`} {...props}>
                <FolderInput size={16} />
              </IconButton>
            )}
          >
            {(close) => (
              <>
                <MenuLabel>Move to</MenuLabel>
                <MenuItem
                  label="No folder"
                  checked={bookmark.groupId === null}
                  onClick={() => {
                    close()
                    void api().invoke('bookmarks:set-group', bookmark.id, null).then(reload)
                  }}
                />
                {folderTree(groups).map(({ group, path: folderPath }) => (
                  <MenuItem
                    key={group.id}
                    label={folderPath}
                    checked={bookmark.groupId === group.id}
                    onClick={() => {
                      close()
                      void api().invoke('bookmarks:set-group', bookmark.id, group.id).then(reload)
                    }}
                  />
                ))}
              </>
            )}
          </Menu>
        )}
        <IconButton size="sm" label="Delete bookmark" onClick={() => void api().invoke('bookmarks:remove', bookmark.id).then(reload)}>
          <X size={14} />
        </IconButton>
      </RowButtons>
    </li>
  )
}

/** Where a folder can move to: anywhere but inside itself. */
export const folderTargets = (group: BookmarkGroup, groups: BookmarkGroup[]) => {
  const tree = folderTree(groups)
  // By place in the tree, not by name: two folders can share one, as after importing from two browsers.
  const at = tree.findIndex((entry) => entry.group.id === group.id)
  if (at === -1) return tree
  let end = at + 1
  while (end < tree.length && tree[end]!.depth > tree[at]!.depth) end++
  return [...tree.slice(0, at), ...tree.slice(end)]
}

/** Everything in a folder, however deep. */
const countIn = (group: BookmarkGroup, groups: BookmarkGroup[], bookmarks: Bookmark[]): number =>
  bookmarks.filter((bookmark) => bookmark.groupId === group.id).length + groups.filter((child) => child.parentId === group.id).reduce((sum, child) => sum + countIn(child, groups, bookmarks), 0)

function NameField({ value, label, onDone }: { value: string; label: string; onDone: (name: string | null) => void }) {
  return (
    <Input
      autoFocus
      aria-label={label}
      defaultValue={value}
      placeholder="Folder name"
      maxLength={80}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => onDone(e.currentTarget.value.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isComposing(e)) e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = ''
          e.currentTarget.blur()
        }
      }}
      className="min-w-0 flex-1"
    />
  )
}

/** A folder's row: click to fold it away, double-click to rename it, and a menu for the rest. */
function FolderRow({ group, groups, count, folded, drops, onFold, onAddInside, reload }: { group: BookmarkGroup; groups: BookmarkGroup[]; count: number; folded: boolean; drops: Drops; onFold: () => void; onAddInside: () => void; reload: () => void }) {
  const [renaming, setRenaming] = useState(drops.naming === group.id)
  const item: BarItem = { kind: 'group', id: group.id }
  const tile = (
    <IconTile>
      <Folder size={18} />
    </IconTile>
  )
  return (
    <div className={cx(ROW, drops.mark(item))} {...drops.props(item)}>
      {renaming ? (
        <>
          {tile}
          <NameField
            value={group.name}
            label={`Name of folder ${group.name}`}
            onDone={(name) => {
              setRenaming(false)
              if (name && name !== group.name) void api().invoke('bookmarks:rename-group', group.id, name).then(reload)
            }}
          />
        </>
      ) : (
        <button type="button" aria-expanded={!folded} onClick={onFold} onDoubleClick={() => setRenaming(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left after:absolute after:inset-0">
          {tile}
          <span className={ROW_TEXT}>
            <span className={ROW_TITLE}>{group.name}</span>
            <span className={ROW_META}>{count === 0 && !groups.some((child) => child.parentId === group.id) ? 'Empty' : howMany(count, 'bookmark')}</span>
          </span>
        </button>
      )}
      <div className={ON_HOVER}>
        <IconButton size="sm" label={`Add a folder inside ${group.name}`} onClick={onAddInside}>
          <FolderPlus size={16} />
        </IconButton>
        <Menu
          label={`Folder ${group.name}`}
          align="end"
          width="w-60"
          trigger={(props) => (
            <IconButton size="sm" label={`More for folder ${group.name}`} {...props}>
              <Ellipsis size={16} />
            </IconButton>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={<Pencil size={16} />}
                label="Rename"
                onClick={() => {
                  close()
                  setRenaming(true)
                }}
              />
              <MenuItem
                icon={<ArrowDownAZ size={16} />}
                label="Sort by name"
                onClick={() => {
                  close()
                  void api().invoke('bookmarks:sort-group', group.id, 'name').then(reload)
                }}
              />
              <MenuItem
                icon={<CalendarArrowDown size={16} />}
                label="Sort by date added"
                onClick={() => {
                  close()
                  void api().invoke('bookmarks:sort-group', group.id, 'date').then(reload)
                }}
              />
              <MenuSeparator />
              <MenuLabel>Move to</MenuLabel>
              <MenuItem
                label="The bar"
                checked={group.parentId === null}
                onClick={() => {
                  close()
                  void api().invoke('bookmarks:move-group', group.id, null).then(reload)
                }}
              />
              {folderTargets(group, groups).map(({ group: target, path }) => (
                <MenuItem
                  key={target.id}
                  label={path}
                  checked={group.parentId === target.id}
                  onClick={() => {
                    close()
                    void api().invoke('bookmarks:move-group', group.id, target.id).then(reload)
                  }}
                />
              ))}
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 size={16} />}
                label="Delete folder"
                hint="What's inside moves up a level"
                onClick={() => {
                  close()
                  void api().invoke('bookmarks:remove-group', group.id).then(reload)
                }}
              />
            </>
          )}
        </Menu>
      </div>
      <ChevronRight aria-hidden size={18} className={cx('shrink-0 text-ink-2 transition-transform', !folded && 'rotate-90')} />
    </div>
  )
}

/** A folder and, set in under it, the folders and bookmarks inside. */
function FolderSection({ group, groups, bookmarks, folded, drops, onFold, reload }: { group: BookmarkGroup; groups: BookmarkGroup[]; bookmarks: Bookmark[]; folded: Set<number>; drops: Drops; onFold: (id: number) => void; reload: () => void }) {
  const [adding, setAdding] = useState(false)
  const inside = bookmarks.filter((bookmark) => bookmark.groupId === group.id)
  const children = groups.filter((child) => child.parentId === group.id)
  const closed = folded.has(group.id)
  return (
    <section aria-label={group.name} className="flex flex-col">
      <FolderRow
        group={group}
        groups={groups}
        count={countIn(group, groups, bookmarks)}
        folded={closed}
        drops={drops}
        onFold={() => onFold(group.id)}
        onAddInside={() => {
          // Its box is inside the folder, so a folded one opens.
          if (closed) onFold(group.id)
          setAdding(true)
        }}
        reload={reload}
      />
      {!closed && (
        <div className="flex flex-col pl-11 max-[720px]:pl-5">
          {adding && (
            <div className={ROW}>
              <IconTile>
                <FolderPlus size={18} />
              </IconTile>
              <NameField
                value=""
                label={`New folder inside ${group.name}`}
                onDone={(name) => {
                  setAdding(false)
                  if (name) void api().invoke('bookmarks:add-group', name, group.id).then(reload)
                }}
              />
            </div>
          )}
          {inside.length > 0 && (
            <ul className={LIST}>
              {inside.map((bookmark) => (
                <BookmarkRow key={bookmark.id} bookmark={bookmark} groups={groups} drops={drops} reload={reload} />
              ))}
            </ul>
          )}
          {children.map((child) => (
            <FolderSection key={child.id} group={child} groups={groups} bookmarks={bookmarks} folded={folded} drops={drops} onFold={onFold} reload={reload} />
          ))}
          {inside.length === 0 && children.length === 0 && !adding && <p className="px-2 pt-1 pb-3 text-sm text-ink-2">Drag a bookmark onto the folder, or move one here with its folder button.</p>}
        </div>
      )}
    </section>
  )
}

export function BookmarksPage() {
  const searchBox = useRef<HTMLInputElement>(null)
  useSlashSearch(searchBox)
  const [bookmarks, setBookmarks] = useState<Bookmark[] | null>(null)
  const [groups, setGroups] = useState<BookmarkGroup[]>([])
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [newFolder, setNewFolder] = useState('')
  const [tidying, setTidying] = useState(false)
  const [folded, setFolded] = useState<Set<number>>(new Set())
  const [fileNote, setFileNote] = useState<{ text: string; error: boolean } | null>(null)

  const load = useCallback(() => {
    void api().invoke('bookmarks:list').then(setBookmarks)
    void api().invoke('bookmarks:groups').then(setGroups)
  }, [])
  const drops = useDrops(load)
  // Read again on coming back: pages are bookmarked, and the bar rearranged, from other tabs.
  useEffect(() => {
    load()
    const again = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load])

  // A bookmarks file is the HTML every browser saves and reads, so nothing is locked in here.
  const importFile = () =>
    void api()
      .invoke('bookmarks:import-html')
      .then(
        (added) => {
          if (added === null) return
          setFileNote({ text: added === 0 ? 'Everything in that file was already bookmarked.' : `Imported ${added} ${added === 1 ? 'bookmark' : 'bookmarks'}, in their folders.`, error: false })
          load()
        },
        (error: Error) => setFileNote({ text: cleanError(error), error: true })
      )
  const exportFile = () =>
    void api()
      .invoke('bookmarks:export-html')
      .then((saved) => saved && setFileNote({ text: 'Saved. Any browser can import that file.', error: false }), (error: Error) => setFileNote({ text: cleanError(error), error: true }))

  if (bookmarks === null) return null
  const all = bookmarks
  const loose = all.filter((bookmark) => bookmark.groupId === null)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const paths = new Map(folderTree(groups).map(({ group, path }) => [group.id, path]))
  const matches = words.length === 0 ? [] : all.filter((bookmark) => words.every((word) => `${bookmark.title} ${bookmark.url} ${paths.get(bookmark.groupId ?? -1) ?? ''}`.toLowerCase().includes(word)))
  const fold = (id: number) => setFolded((current) => new Set(current.has(id) ? [...current].filter((other) => other !== id) : [...current, id]))

  if (all.length === 0 && groups.length === 0)
    return (
      <>
        <EmptyState
          action={
            <Button variant="primary" onClick={importFile}>
              Import a bookmarks file
            </Button>
          }
        >
          Press <kbd className="sc-kbd">Ctrl</kbd> <kbd className="sc-kbd">D</kbd> on any page to bookmark it, or drag a link up to the bar. You can also bring bookmarks from another browser in Settings, or from a file.
        </EmptyState>
        {fileNote && <FileNote {...fileNote} />}
      </>
    )

  return (
    <>
      <PageActions>
        <Button onClick={() => setCreating(true)}>
          <Icon name="plus" size={14} />
          New folder
        </Button>
        <Menu
          label="Bookmark tools"
          align="end"
          width="w-72"
          trigger={(props) => (
            <IconButton variant="filled" label="More bookmark actions" className="size-11!" {...props}>
              <Ellipsis size={18} />
            </IconButton>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={<FileUp size={16} />}
                label="Import a bookmarks file"
                hint="The HTML file every browser saves"
                onClick={() => {
                  close()
                  importFile()
                }}
              />
              <MenuItem
                icon={<FileDown size={16} />}
                label="Export as a file"
                onClick={() => {
                  close()
                  exportFile()
                }}
              />
              {all.length > 1 && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    icon={<ListChecks size={16} />}
                    label="Tidy up"
                    hint="Find duplicates and dead links"
                    onClick={() => {
                      close()
                      setTidying(true)
                    }}
                  />
                </>
              )}
            </>
          )}
        </Menu>
      </PageActions>
      <div className="flex flex-col gap-3">
        {/* Chromium draws a search box's clear cross in its own blue. */}
        <Input type="search" ref={searchBox} aria-label="Search bookmarks" placeholder="Search bookmarks" className="[&::-webkit-search-cancel-button]:grayscale" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
        {fileNote && <FileNote {...fileNote} />}
      </div>
      {creating && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void api()
              .invoke('bookmarks:add-group', newFolder.trim(), null)
              .then(() => {
                setNewFolder('')
                setCreating(false)
                load()
              })
          }}
        >
          <Input autoFocus aria-label="New folder name" placeholder="Folder name" maxLength={80} className="min-w-48 flex-1" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setCreating(false)} />
          <span className="flex gap-2">
            <Button type="submit" disabled={!newFolder.trim()}>
              Add folder
            </Button>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </span>
        </form>
      )}
      {tidying && <TidyUp bookmarks={all} onClose={() => setTidying(false)} reload={load} />}
      {words.length > 0 ? (
        matches.length === 0 ? (
          <NoMatches />
        ) : (
          <ul aria-label="Matching bookmarks" className={LIST}>
            {matches.map((bookmark) => (
              <BookmarkRow key={bookmark.id} bookmark={bookmark} groups={groups} path={bookmark.groupId === null ? undefined : paths.get(bookmark.groupId)} reload={load} />
            ))}
          </ul>
        )
      ) : (
        <div className="flex flex-col">
          <p className={cx(LIST_LABEL, 'pb-1.5')}>
            {drops.overPage ? 'Let go to bookmark it' : `${howMany(all.length, 'bookmark')}${groups.length > 0 ? `, ${howMany(groups.length, 'folder')}` : ''}`}
          </p>
          {groups
            .filter((group) => group.parentId === null)
            .map((group) => (
              <FolderSection key={group.id} group={group} groups={groups} bookmarks={all} folded={folded} drops={drops} onFold={fold} reload={load} />
            ))}
          {loose.length > 0 && (
            <section aria-label="Not in a folder" className={cx('flex flex-col', groups.length > 0 && 'pt-6')}>
              {groups.length > 0 && <h2 className={cx(LIST_LABEL, 'pb-1.5')}>Not in a folder</h2>}
              <ul className={LIST}>
                {loose.map((bookmark) => (
                  <BookmarkRow key={bookmark.id} bookmark={bookmark} groups={groups} drops={drops} reload={load} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  )
}

/** How importing or exporting a file went. */
function FileNote({ text, error }: { text: string; error: boolean }) {
  return (
    <p role={error ? 'alert' : 'status'} className={error ? 'text-danger' : undefined}>
      {text}
    </p>
  )
}

/**
 * Finds bookmarks saved twice and pages that are gone, and removes them only when asked: each one,
 * or all of a kind after a second press.
 */
function TidyUp({ bookmarks, onClose, reload }: { bookmarks: Bookmark[]; onClose: () => void; reload: () => void }) {
  const [checks, setChecks] = useState<LinkCheck[] | null>(null)
  const [checking, setChecking] = useState(false)
  const duplicates = duplicateBookmarks(bookmarks)
  const extra = duplicates.flatMap((set) => set.slice(1))
  const deadUrls = new Set((checks ?? []).filter((check) => check.state === 'dead').map((check) => check.url))
  const dead = bookmarks.filter((bookmark) => deadUrls.has(bookmark.url))
  const unknown = (checks ?? []).filter((check) => check.state === 'unknown').length
  const remove = (ids: number[]) => void Promise.all(ids.map((id) => api().invoke('bookmarks:remove', id))).then(reload)
  const check = () => {
    setChecking(true)
    const urls = [...new Set(bookmarks.map((bookmark) => bookmark.url))].filter((url) => /^https?:/i.test(url))
    void (async () => {
      const found: LinkCheck[] = []
      for (let at = 0; at < urls.length; at += MAX_LINKS_CHECKED) {
        const part = urls.slice(at, at + MAX_LINKS_CHECKED)
        found.push(...(await api().invoke('bookmarks:check-links', part).catch(() => part.map((url) => ({ url, state: 'unknown' as const, status: null })))))
      }
      setChecks(found)
      setChecking(false)
    })()
  }
  const answer = (bookmark: Bookmark) => {
    const status = checks?.find((one) => one.url === bookmark.url)?.status ?? 0
    return status ? `Answered ${status}` : 'The site no longer exists'
  }
  const row = (bookmark: Bookmark, note: string) => {
    const name = bookmark.title || bookmark.url
    return (
      <li key={bookmark.id} className={CARD_ROW}>
        <SiteTile name={name} icon={bookmark.icon} />
        <span className={ROW_TEXT}>
          <a href={bookmark.url} className={cx(ROW_LINK, ROW_TITLE)}>
            {name}
          </a>
          <span className={ROW_META}>{note}</span>
        </span>
        <Button size="sm" className={cx('relative', ON_LIT_ROW)} onClick={() => remove([bookmark.id])}>
          Remove
        </Button>
      </li>
    )
  }
  return (
    <Card
      title="Tidy up"
      label="Tidy up bookmarks"
      description="Nothing is removed until you press Remove."
      bodyClassName="flex flex-col gap-6"
      actions={
        <IconButton size="sm" label="Close tidy up" onClick={onClose}>
          <X size={16} />
        </IconButton>
      }
    >
      <div className="flex flex-col gap-1">
        <div className="flex min-h-9 items-center justify-between gap-3">
          <h3 className="text-md">Saved more than once</h3>
          {extra.length > 1 && (
            <ConfirmButton size="sm" confirmLabel={`Remove ${extra.length}?`} onConfirm={() => remove(extra.map((bookmark) => bookmark.id))}>
              Remove all {extra.length} copies
            </ConfirmButton>
          )}
        </div>
        {extra.length === 0 ? <p className="text-sm text-ink-2">No duplicates.</p> : <ul>{extra.map((bookmark) => row(bookmark, 'A copy; the first one stays'))}</ul>}
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex min-h-9 items-center justify-between gap-3">
          <h3 className="text-md">Pages that are gone</h3>
          {checks === null ? (
            <Button size="sm" disabled={checking} onClick={check}>
              {checking ? 'Checking…' : `Check ${bookmarks.length} links`}
            </Button>
          ) : (
            dead.length > 1 && (
              <ConfirmButton size="sm" confirmLabel={`Remove ${dead.length}?`} onConfirm={() => remove(dead.map((bookmark) => bookmark.id))}>
                Remove all {dead.length}
              </ConfirmButton>
            )
          )}
        </div>
        {checks === null ? (
          <p className="max-w-[68ch] text-sm text-ink-2">Asks each site whether the page is still there. Sites see a visit from scTerra, without your sign-ins.</p>
        ) : dead.length === 0 ? (
          <p role="status" className="text-sm text-ink-2">
            Every page answered{unknown > 0 ? `, apart from ${unknown} that didn’t reply in time, so they’re left alone` : ''}.
          </p>
        ) : (
          <ul aria-label="Pages that are gone">{dead.map((bookmark) => row(bookmark, answer(bookmark)))}</ul>
        )}
      </div>
    </Card>
  )
}
