import { Plus, X } from 'lucide-react'
import { useRef } from 'react'
import { isCodeChat, type ChatSummary } from '@scbrowser/shared'
import { Button, IconButton, Spinner } from '@scbrowser/ui'
import { useCovers } from '../../shared/useCovers'
import { EmptyState } from '../EmptyState'
import { useFocusBack } from '../useFocusBack'
import { useActivity } from './CodeSessions'

const folderName = (folder: string | undefined) => (folder ? (folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder) : 'No folder')

function ago(time: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`
  return `${Math.round(minutes / (60 * 24))} d ago`
}

/**
 * Every Terra Code session at a glance, in three columns: the ones waiting for an answer, the ones
 * working, and the rest by when they last changed. For running several at once; each opens its session.
 */
export function SessionsBoard({ chats, onClose }: { chats: ChatSummary[]; onClose: () => void }) {
  const { running, waiting } = useActivity()
  const root = useRef<HTMLElement>(null)
  useFocusBack()
  useCovers(root)
  const sessions = chats.filter((chat) => isCodeChat(chat.id) && !chat.archived).sort((a, b) => b.updatedAt - a.updatedAt)
  const columns: { title: string; list: ChatSummary[]; tone: 'waiting' | 'running' | 'done' }[] = [
    { title: 'Needs you', list: sessions.filter((chat) => waiting.has(chat.id)), tone: 'waiting' },
    { title: 'Working', list: sessions.filter((chat) => running.has(chat.id) && !waiting.has(chat.id)), tone: 'running' },
    { title: 'Recent', list: sessions.filter((chat) => !running.has(chat.id) && !waiting.has(chat.id)).slice(0, 24), tone: 'done' }
  ]
  return (
    <section ref={root} aria-label="All sessions" className="absolute inset-0 z-50 flex flex-col overflow-y-auto bg-page px-8 pt-8 pb-8 max-[720px]:px-4 max-[720px]:pt-4">
      <header className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-3 pb-6">
        <h1 className="flex-1">All sessions</h1>
        <Button size="sm" onClick={() => (location.href = 'sc://assistant/?mode=code')}>
          <Plus aria-hidden size={16} />
          New session
        </Button>
        <IconButton label="Close the board" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </header>
      {sessions.length === 0 ? (
        <EmptyState>Sessions you start show here, sorted into the ones that need you, the ones working and the rest.</EmptyState>
      ) : (
        <div className="grid grid-cols-3 gap-6 max-[900px]:grid-cols-1">
          {columns.map((column) => (
            <section key={column.title} aria-label={column.title} className="flex min-w-0 flex-col gap-2">
              <h2 className="flex items-baseline gap-2 text-lg leading-[1.3]">
                {column.title}
                <span className="text-base font-regular tracking-normal text-ink-2 tabular-nums">{column.list.length}</span>
              </h2>
              {column.list.length === 0 && <p className="text-ink-2">None</p>}
              <ul className="-mx-2.5 flex flex-col">
                {column.list.map((chat) => (
                  <li key={chat.id}>
                    <a href={`sc://assistant/?chat=${encodeURIComponent(chat.id)}`} title={chat.name ?? chat.title} className="flex min-h-14 items-start gap-2.5 rounded-md px-2.5 py-2 transition-colors hover:bg-panel">
                      {column.tone !== 'done' && <span className="grid h-5.5 w-3.5 shrink-0 place-items-center">{column.tone === 'waiting' ? <span aria-hidden className="size-2.5 rounded-xs bg-accent" /> : <Spinner />}</span>}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{chat.name ?? chat.title}</span>
                        <span className="truncate text-sm text-ink-2 tabular-nums">
                          {folderName(chat.folder)} · {ago(chat.updatedAt)}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  )
}
