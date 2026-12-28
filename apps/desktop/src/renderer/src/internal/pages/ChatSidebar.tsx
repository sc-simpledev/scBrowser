import { Archive, ArchiveRestore, Ellipsis, FolderClosed, Pencil, Shapes, SquareTerminal, Star, StarOff, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cx, IconButton, MenuItem, MenuLabel, MenuPanel, MenuSeparator, useDismiss } from '@scbrowser/ui'
import { calendarDaysBetween, isCodeChat, type ChatSummary, type ProjectSummary } from '@scbrowser/shared'
import { api } from '../api'
import { NewRow, RenameBox, SideColumn, SideItem, SideLabel, SideRow, SideSearch } from '../SideColumn'

export type AssistantSection = 'projects' | 'artifacts'

const dayLabel = (time: number) => {
  // By the calendar: a chat from last night is yesterday's, even a few hours on.
  const days = calendarDaysBetween(time, Date.now())
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'This week' : days < 31 ? 'This month' : 'Older'
}

/**
 * A row's menu, placed against the window rather than the list, so the list's scrolling can't cut it
 * off: below the button, or above it near the bottom.
 */
function RowMenu({ label, anchor, onClose, children }: { label: string; anchor: HTMLElement; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null)
  useDismiss(ref, (escaped) => {
    if (escaped) anchor.focus()
    onClose()
  })
  useLayoutEffect(() => {
    const at = anchor.getBoundingClientRect()
    const height = ref.current?.offsetHeight ?? 200
    const below = at.bottom + 4 + height < innerHeight - 8
    setPlace({ top: below ? at.bottom + 4 : Math.max(8, at.top - 4 - height), left: Math.max(8, Math.min(at.left, innerWidth - 232)) })
    const box = ref.current
    // A row picked with the keys goes with the menu, so its button has them again.
    return () => {
      if (box?.querySelector(':focus-visible')) anchor.focus()
    }
  }, [anchor])
  // Only once it's placed: what's hidden can't take the keyboard.
  const placed = place !== null
  useLayoutEffect(() => {
    if (placed) ref.current?.querySelector<HTMLElement>('[role="menu"]')?.focus({ preventScroll: true })
  }, [placed])
  return (
    <div ref={ref} className="fixed z-50" style={place ?? { visibility: 'hidden', top: 0, left: 0 }}>
      <MenuPanel label={label} className="w-56">
        {children}
      </MenuPanel>
    </div>
  )
}

function ChatRow({ chat, current, projects, find, onDelete, onChanged }: { chat: ChatSummary; current: boolean; projects: ProjectSummary[]; find?: string; onDelete: (id: string) => void; onChanged: () => void }) {
  const [renaming, setRenaming] = useState(false)
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const flag = (patch: { pinned?: boolean; archived?: boolean; name?: string | null; project?: string | null }) => void api().invoke('chats:flag', chat.id, patch).then(onChanged)
  const project = projects.find((one) => one.id === chat.project)
  if (renaming)
    return (
      <li>
        <RenameBox
          label="Chat name"
          value={chat.name ?? chat.title}
          onDone={(name) => {
            setRenaming(false)
            if (name !== undefined) flag({ name })
          }}
        />
      </li>
    )
  return (
    <>
      <SideItem
        // Found by what was said, it opens on the message that matched (`find`).
        href={`sc://assistant/?chat=${encodeURIComponent(chat.id)}${find ? `&find=${encodeURIComponent(find)}` : ''}`}
        title={project ? `${chat.title} · ${project.name}` : isCodeChat(chat.id) ? `Terra Code: ${chat.title}` : chat.title}
        current={current}
        open={!!menu}
        before={isCodeChat(chat.id) && <SquareTerminal aria-label="Terra Code" size={16} className="shrink-0" />}
        after={project && <FolderClosed aria-label={`In ${project.name}`} size={14} />}
        buttons={
          <IconButton size="sm" label="Chat options" aria-haspopup="menu" aria-expanded={!!menu} onMouseDown={(e) => menu && e.stopPropagation()} onClick={(e) => setMenu(menu ? null : e.currentTarget)}>
            <Ellipsis size={16} />
          </IconButton>
        }
      >
        {chat.title}
      </SideItem>
      {menu && (
        <RowMenu label={`Options for ${chat.title}`} anchor={menu} onClose={() => setMenu(null)}>
          <MenuItem
            icon={chat.pinned ? <StarOff size={16} /> : <Star size={16} />}
            label={chat.pinned ? 'Unstar' : 'Star'}
            onClick={() => {
              setMenu(null)
              flag({ pinned: !chat.pinned })
            }}
          />
          <MenuItem
            icon={<Pencil size={16} />}
            label="Rename chat"
            onClick={() => {
              setMenu(null)
              setRenaming(true)
            }}
          />
          {!isCodeChat(chat.id) && projects.length > 0 && (
            <>
              <MenuSeparator />
              <MenuLabel>Project</MenuLabel>
              <div tabIndex={-1} className="sc-scroll-quiet flex max-h-40 flex-col overflow-y-auto">
                <MenuItem
                  label="None"
                  checked={!chat.project}
                  onClick={() => {
                    setMenu(null)
                    flag({ project: null })
                  }}
                />
                {projects.map((one) => (
                  <MenuItem
                    key={one.id}
                    label={one.name}
                    checked={chat.project === one.id}
                    onClick={() => {
                      setMenu(null)
                      flag({ project: one.id })
                    }}
                  />
                ))}
              </div>
            </>
          )}
          <MenuSeparator />
          <MenuItem
            icon={chat.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
            label={chat.archived ? 'Unarchive' : 'Archive'}
            hint={chat.archived ? undefined : 'Out of the list, kept to find again'}
            onClick={() => {
              setMenu(null)
              flag({ archived: !chat.archived, ...(chat.archived ? {} : { pinned: false }) })
            }}
          />
          <MenuItem
            danger
            icon={<Trash2 size={16} />}
            label="Delete chat"
            onClick={() => {
              setMenu(null)
              onDelete(chat.id)
            }}
          />
        </RowMenu>
      )}
    </>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col">
      <SideLabel>{label}</SideLabel>
      <ul className="flex flex-col">{children}</ul>
    </div>
  )
}

/**
 * The assistant's sidebar, new chat, search, Projects and Artifacts at the
 * top; starred chats, then the rest by when; Settings at the foot.
 */
export function ChatSidebar({
  chats,
  current,
  projects,
  section,
  onSection,
  onDelete,
  onChanged,
  head,
  newHref = 'sc://assistant/'
}: {
  chats: ChatSummary[]
  current: string | null
  projects: ProjectSummary[]
  section: AssistantSection | null
  onSection: (section: AssistantSection) => void
  onDelete: (id: string) => void
  onChanged: () => void
  /** The mode switch and the fold button, at the very top. */
  head?: ReactNode
  newHref?: string
}) {
  const [showArchived, setShowArchived] = useState(false)
  const [query, setQuery] = useState('')
  const [inside, setInside] = useState<string[]>([])
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  // What was said counts too, a moment after typing stops.
  useEffect(() => {
    if (words.join(' ').length < 2) return setInside([])
    let live = true
    const timer = setTimeout(() => void api().invoke('chats:search', query).then((ids) => live && setInside(ids), () => undefined), 180)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps
  const matching = chats.filter((chat) => words.length === 0 || words.every((word) => chat.title.toLowerCase().includes(word)) || inside.includes(chat.id))
  const shown = matching.filter((chat) => !chat.archived)
  const archived = matching.filter((chat) => chat.archived)
  const starred = shown.filter((chat) => chat.pinned)
  const rest = shown.filter((chat) => !chat.pinned)
  const days = Map.groupBy(rest, (chat) => dayLabel(chat.updatedAt))
  const row = (chat: ChatSummary) => <ChatRow key={chat.id} chat={chat} current={chat.id === current} projects={projects} find={inside.includes(chat.id) && !isCodeChat(chat.id) ? query.trim() : undefined} onDelete={onDelete} onChanged={onChanged} />

  return (
    <SideColumn head={head}>
      <nav aria-label="Assistant" className={cx('flex shrink-0 flex-col px-3', !head && 'pt-3')}>
        <NewRow label="New chat" onClick={() => (location.href = newHref)} />
        <SideSearch label="Search chats" title="Titles and what was said" value={query} onChange={setQuery} />
        <SideRow icon={FolderClosed} label="Projects" active={section === 'projects'} onClick={() => onSection('projects')} trailing={projects.length > 0 ? <span className="text-xs text-ink-2 tabular-nums">{projects.length}</span> : undefined} />
        <SideRow icon={Shapes} label="Artifacts" active={section === 'artifacts'} onClick={() => onSection('artifacts')} />
      </nav>
      <nav aria-label="Saved chats" className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {chats.length === 0 ? (
          <p className="px-3 pt-5 text-sm text-ink-2">Your chats show here, kept on this device.</p>
        ) : shown.length === 0 ? (
          words.length > 0 && <p className="px-3 pt-5 text-sm text-ink-2">No chats match that.</p>
        ) : (
          <>
            {starred.length > 0 && <Group label="Starred">{starred.map(row)}</Group>}
            {[...days].map(([day, list]) => (
              <Group key={day} label={day}>
                {list.map(row)}
              </Group>
            ))}
          </>
        )}
        {/* Archived chats stay out of the way, a press away. */}
        {archived.length > 0 && (
          <div className="flex flex-col">
            <SideLabel open={showArchived} onToggle={() => setShowArchived(!showArchived)} trailing={<span className="tabular-nums">{archived.length}</span>}>
              Archived
            </SideLabel>
            {showArchived && (
              <ul aria-label="Archived chats" className="flex flex-col">
                {archived.map(row)}
              </ul>
            )}
          </div>
        )}
      </nav>
    </SideColumn>
  )
}
