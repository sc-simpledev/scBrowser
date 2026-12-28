import { AtSign, ChevronRight, File, Folder, FolderOpen, Pin, PinOff, SquareArrowOutUpRight } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cx, IconButton, Spinner } from '@scbrowser/ui'
import type { CoderChange, CoderDirEntry } from '@scbrowser/shared'
import { api } from '../api'
import { NOTE, PROBLEM } from './codeLook'

/**
 * The project as a tree: folders open in place, a small square on what this session changed, and a
 * click attaches a file to the message.
 */
export function FilesTab({ sessionId, changes, pins, onPin, onAttach, onOpenFile }: { sessionId: string; changes: CoderChange[]; pins: string[]; onPin: (path: string) => void; onAttach: (path: string) => void; onOpenFile: (path: string) => void }) {
  const [entries, setEntries] = useState<Record<string, CoderDirEntry[] | 'loading' | 'failed'>>({})
  const [open, setOpen] = useState<Set<string>>(new Set())
  const load = useCallback(
    (path: string) => {
      setEntries((current) => ({ ...current, [path]: current[path] && current[path] !== 'failed' ? current[path] : 'loading' }))
      void api()
        .invoke('coder:list-dir', sessionId, path)
        .then(
          (list) => setEntries((current) => ({ ...current, [path]: list })),
          () => setEntries((current) => ({ ...current, [path]: 'failed' }))
        )
    },
    [sessionId]
  )
  useEffect(() => {
    setEntries({})
    setOpen(new Set())
    load('')
  }, [load])
  const changed = new Set(changes.map((change) => change.path))
  const holdsChange = (dir: string) => changes.some((change) => change.path.startsWith(`${dir}/`))
  const toggle = (path: string) => {
    const next = new Set(open)
    if (next.has(path)) next.delete(path)
    else {
      next.add(path)
      load(path)
    }
    setOpen(next)
  }

  const level = (path: string, depth: number) => {
    const list = entries[path]
    if (list === 'loading' || list === undefined) return <Spinner label="Loading" className="mx-2.5 my-2.5" />
    if (list === 'failed') return <p className={cx(PROBLEM, 'px-2.5 py-1.5')}>This folder couldn’t be read.</p>
    if (list.length === 0) return <p className={cx(NOTE, 'py-1.5')} style={{ paddingLeft: 32 + depth * 14 }}>Empty</p>
    return (
      <ul role="group" className="flex flex-col">
        {list.map((entry) => (
          <li key={entry.path} role="treeitem" aria-expanded={entry.dir ? open.has(entry.path) : undefined}>
            <div className="group/file relative flex h-9 min-w-0 items-center rounded-md pr-1 hover:bg-hover" style={{ paddingLeft: 8 + depth * 14 }}>
              <button
                type="button"
                title={entry.dir ? entry.path : `${entry.path}\nAttach it to your message`}
                onClick={() => (entry.dir ? toggle(entry.path) : onAttach(entry.path))}
                className="flex h-9 min-w-0 flex-1 items-center gap-1.5 text-left text-sm"
              >
                <ChevronRight aria-hidden size={14} className={cx('shrink-0 text-ink-2 transition-transform', !entry.dir && 'invisible', open.has(entry.path) && 'rotate-90')} />
                {entry.dir ? open.has(entry.path) ? <FolderOpen aria-hidden size={16} className="shrink-0 text-ink-nav" /> : <Folder aria-hidden size={16} className="shrink-0 text-ink-nav" /> : <File aria-hidden size={16} className="shrink-0 text-ink-nav" />}
                <span className={cx('min-w-0 truncate', !entry.dir && 'font-mono text-xs')}>{entry.name}</span>
                {pins.includes(entry.path) && <Pin role="img" aria-label="Pinned" size={14} className="shrink-0 text-ink-nav" />}
                {(changed.has(entry.path) || (entry.dir && !open.has(entry.path) && holdsChange(entry.path))) && <span role="img" aria-label="Changed in this session" className="size-2 shrink-0 rounded-xs bg-accent" />}
              </button>
              {!entry.dir && (
                // Over the row's end on its own fill, so a long name keeps the room until they're wanted.
                <span className="absolute right-1 flex shrink-0 rounded-sm bg-soft opacity-0 group-hover/file:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                  <IconButton size="sm" label={`Attach ${entry.name}`} onClick={() => onAttach(entry.path)}>
                    <AtSign size={14} />
                  </IconButton>
                  <IconButton size="sm" label={pins.includes(entry.path) ? `Unpin ${entry.name}` : `Pin ${entry.name} to every message`} aria-pressed={pins.includes(entry.path)} onClick={() => onPin(entry.path)}>
                    {pins.includes(entry.path) ? <PinOff size={14} /> : <Pin size={14} />}
                  </IconButton>
                  <IconButton size="sm" label={`Open ${entry.name} in your editor`} onClick={() => onOpenFile(entry.path)}>
                    <SquareArrowOutUpRight size={14} />
                  </IconButton>
                </span>
              )}
            </div>
            {entry.dir && open.has(entry.path) && level(entry.path, depth + 1)}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div role="region" aria-label="Files" className="flex flex-col gap-2 px-1.5 pt-3">
      <p className={cx(NOTE, 'px-2.5')}>Click a file to attach it to your message, or pin it to send it with every message. A small square marks what this session changed.</p>
      <div role="tree" aria-label="Project files">
        {level('', 0)}
      </div>
    </div>
  )
}
