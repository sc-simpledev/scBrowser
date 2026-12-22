import { Archive, ArchiveRestore, LayoutGrid, Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { cx, IconButton, Spinner } from '@scbrowser/ui'
import { isCodeChat, type ChatSummary } from '@scbrowser/shared'
import { api } from '../api'
import { NewRow, RenameBox, SideColumn, SideItem, SideLabel, SideRow, SideSearch } from '../SideColumn'

const folderName = (path: string | undefined) => (path ? (path.split(/[\\/]/).filter(Boolean).at(-1) ?? path) : 'No folder')

const ago = (time: number) => {
  const minutes = Math.floor((Date.now() - time) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days} d` : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** Which sessions are working, and which wait for an answer, looked at again every few seconds and on every event. */
export function useActivity(): { running: Set<string>; waiting: Set<string> } {
  const [activity, setActivity] = useState({ running: new Set<string>(), waiting: new Set<string>() })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = () => void api().invoke('coder:activity').then(({ running, waiting }) => setActivity({ running: new Set(running), waiting: new Set(waiting) }), () => undefined)
    const soon = () => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        load()
      }, 300)
    }
    load()
    const every = setInterval(load, 4000)
    const off = window.scbInternal.onCoderEvent((event) => (event.type === 'approval' || event.type === 'done' || event.type === 'error' || event.type === 'thinking') && soon())
    return () => {
      clearInterval(every)
      off()
      if (timer) clearTimeout(timer)
    }
  }, [])
  return activity
}

function SessionRow({ chat, current, running, waiting, onFlag, onDelete }: { chat: ChatSummary; current: boolean; running: boolean; waiting: boolean; onFlag: (flags: { pinned?: boolean; archived?: boolean; name?: string | null }) => void; onDelete: () => void }) {
  const [renaming, setRenaming] = useState(false)
  if (renaming)
    return (
      <li>
        <RenameBox
          label="Session name"
          value={chat.name ?? chat.title}
          onDone={(name) => {
            setRenaming(false)
            if (name !== undefined) onFlag({ name })
          }}
        />
      </li>
    )
  return (
    <SideItem
      href={`sc://assistant/?chat=${encodeURIComponent(chat.id)}`}
      title={chat.title}
      current={current}
      after={ago(chat.updatedAt)}
      before={
        waiting ? (
          <span aria-hidden title="Needs you: waiting for your answer" className="size-2.5 shrink-0 rounded-xs bg-accent" />
        ) : running ? (
          <Spinner />
        ) : (
          chat.pinned && <Pin aria-label="Pinned" size={14} className="shrink-0" />
        )
      }
      buttons={
        <>
          <IconButton size="sm" className="size-6!" label="Rename" onClick={() => setRenaming(true)}>
            <Pencil size={14} />
          </IconButton>
          <IconButton size="sm" className="size-6!" label={chat.pinned ? 'Unpin' : 'Pin'} onClick={() => onFlag({ pinned: !chat.pinned })}>
            {chat.pinned ? <PinOff size={14} /> : <Pin size={14} />}
          </IconButton>
          <IconButton size="sm" className="size-6!" label={chat.archived ? 'Bring back' : 'Archive'} onClick={() => onFlag({ archived: !chat.archived, pinned: false })}>
            {chat.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
          </IconButton>
          <IconButton size="sm" className="size-6!" label="Delete chat" onClick={onDelete}>
            <Trash2 size={14} />
          </IconButton>
        </>
      }
    >
      {chat.title}
      {waiting && <span className="sr-only"> Needs you</span>}
    </SideItem>
  )
}

/**
 * Terra Code's sessions: grouped by project, the ones that are working or
 * waiting for an answer marked, with search, pinning and an archive for ones done with.
 */
export function CodeSessions({ chats, current, onDelete, onChanged, onBoard, head }: { chats: ChatSummary[]; current: string | null; onDelete: (id: string) => void; onChanged: () => void; /** Shows every session as a board. */ onBoard?: () => void; /** The mode switch and the fold button, at the very top. */ head?: ReactNode }) {
  const { running, waiting } = useActivity()
  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const flag = (id: string, flags: { pinned?: boolean; archived?: boolean; name?: string | null }) => void api().invoke('chats:flag', id, flags).then(onChanged)

  const sessions = useMemo(() => {
    const wanted = query.trim().toLowerCase()
    return chats.filter((chat) => isCodeChat(chat.id) && (!wanted || chat.title.toLowerCase().includes(wanted) || folderName(chat.folder).toLowerCase().includes(wanted)))
  }, [chats, query])
  const live = sessions.filter((chat) => !chat.archived)
  const archived = sessions.filter((chat) => chat.archived)
  const pinned = live.filter((chat) => chat.pinned)
  // Projects in the order they were last worked in.
  const groups = useMemo(() => {
    const byFolder = new Map<string, ChatSummary[]>()
    for (const chat of live.filter((candidate) => !candidate.pinned)) byFolder.set(chat.folder ?? '', [...(byFolder.get(chat.folder ?? '') ?? []), chat])
    return [...byFolder]
  }, [live])

  const row = (chat: ChatSummary) => <SessionRow key={chat.id} chat={chat} current={chat.id === current} running={running.has(chat.id)} waiting={waiting.has(chat.id)} onFlag={(flags) => flag(chat.id, flags)} onDelete={() => onDelete(chat.id)} />
  const toggleGroup = (folder: string) =>
    setFolded((current) => {
      const next = new Set(current)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })

  return (
    <SideColumn head={head}>
      <nav aria-label="Saved chats" className={cx('flex min-h-0 flex-1 flex-col', !head && 'pt-3')}>
        <div className="flex shrink-0 flex-col px-3">
          <NewRow label="New session" onClick={() => (location.href = 'sc://assistant/?mode=code')} />
          <SideSearch label="Search sessions" value={query} onChange={setQuery} />
          {onBoard && <SideRow icon={LayoutGrid} label="All sessions" onClick={onBoard} />}
        </div>
        <div className="sc-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
          {sessions.length === 0 && <p className="px-3 pt-5 text-sm text-ink-2">{query ? 'No sessions match.' : 'Your Terra Code sessions will appear here.'}</p>}
          {pinned.length > 0 && (
            <section aria-label="Pinned">
              <SideLabel>Pinned</SideLabel>
              <ul className="flex flex-col">{pinned.map(row)}</ul>
            </section>
          )}
          {groups.map(([folder, list]) => (
            <section key={folder} aria-label={folderName(folder)}>
              <SideLabel
                open={!folded.has(folder)}
                onToggle={() => toggleGroup(folder)}
                title={folder || undefined}
                trailing={folded.has(folder) && list.some((chat) => waiting.has(chat.id) || running.has(chat.id)) && <span aria-hidden className="size-2.5 rounded-xs bg-accent" />}
              >
                {folderName(folder)}
              </SideLabel>
              {!folded.has(folder) && <ul className="flex flex-col">{list.map(row)}</ul>}
            </section>
          ))}
          {archived.length > 0 && (
            <section aria-label="Archived">
              <SideLabel open={showArchived} onToggle={() => setShowArchived(!showArchived)} trailing={<span className="tabular-nums">{archived.length}</span>}>
                Archived
              </SideLabel>
              {showArchived && <ul className="flex flex-col">{archived.map(row)}</ul>}
            </section>
          )}
        </div>
      </nav>
    </SideColumn>
  )
}
