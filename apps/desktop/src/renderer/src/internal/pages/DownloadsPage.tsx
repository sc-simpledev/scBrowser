import { File, FolderOpen, Pencil, Sparkles, SquareArrowOutUpRight, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button, cx, Icon, IconButton, Input } from '@scbrowser/ui'
import { canRetryDownload, downloadLine, type DownloadAction, type DownloadInfo } from '@scbrowser/shared'
import { api } from '../api'
import { EmptyState } from '../EmptyState'
import { IconTile } from '../IconTile'
import { LIST, LIST_LABEL, ROW, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { PageActions } from '../PageHeader'
import { RowButtons } from '../RowButtons'

const POLL_MS = 1000

/** Renaming a finished file in place, with an optional name suggested by the AI from its name and address. */
function RenameForm({ download, onDone }: { download: DownloadInfo; onDone: () => void }) {
  const dot = download.filename.lastIndexOf('.')
  const [name, setName] = useState(dot > 0 ? download.filename.slice(0, dot) : download.filename)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const extension = dot > 0 ? download.filename.slice(dot) : ''
  const fail = (failure: Error) => setError(failure.message.replace(/^.*Error: /, ''))
  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        void api().invoke('downloads:rename', download.id, `${name.trim()}${extension}`).then(onDone, fail)
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex min-w-72 flex-1 items-center gap-2">
          <Input autoFocus aria-label={`New name for ${download.filename}`} className="min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onDone()} />
          {extension && <span className="text-ink-2">{extension}</span>}
          <IconButton
            label="Suggest a name with AI"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              setError(null)
              void api()
                .invoke('downloads:suggest-name', download.id)
                // The suggestion only ends in the extension when the main process recognised one, so it's checked rather than cut blind.
                .then((suggested) => setName((extension && suggested.endsWith(extension) ? suggested.slice(0, -extension.length) : suggested) || suggested), fail)
                .finally(() => setBusy(false))
            }}
          >
            <Sparkles size={18} />
          </IconButton>
        </span>
        <span className="flex gap-2">
          <Button type="submit" disabled={!name.trim()}>
            Rename
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </span>
      </div>
      <span role={error ? 'alert' : undefined} className={cx('text-sm', error ? 'text-danger' : 'text-ink-2')}>
        {error ?? (busy ? 'Asking your AI…' : 'The AI only sees the file’s name and address.')}
      </span>
    </form>
  )
}

export function DownloadsPage() {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [downloads, setDownloads] = useState<DownloadInfo[]>([])

  const load = useCallback(() => void api().invoke('downloads:list').then(setDownloads), [])
  useEffect(() => {
    load()
    const timer = setInterval(load, POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  const act = (id: string, action: DownloadAction) => void api().invoke('downloads:action', id, action).then(load)
  const running = (d: DownloadInfo) => d.state === 'progressing' || d.state === 'paused'

  if (downloads.length === 0) return <EmptyState>Files you download appear here, with their progress.</EmptyState>

  return (
    <>
      <PageActions>
        <Button onClick={() => void api().invoke('browser:open', 'sc://settings/#browsing')}>Folders and rules</Button>
        <Button disabled={downloads.every(running)} onClick={() => void api().invoke('downloads:clear').then(load)}>
          Clear finished
        </Button>
      </PageActions>
      <div className="flex flex-col gap-1.5">
        <p className={LIST_LABEL}>
          {downloads.length} {downloads.length === 1 ? 'file' : 'files'}
          {downloads.some(running) && `, ${downloads.filter(running).length} in progress`}
        </p>
        <ul aria-label="Downloads" className={LIST}>
          {downloads.map((d) => {
            const fraction = d.totalBytes > 0 ? Math.min(1, d.receivedBytes / d.totalBytes) : null
            const failed = d.state === 'cancelled' || d.state === 'interrupted'
            return (
              <li
                key={d.id}
                // A finished file can be dragged out into another app, as from Chrome's downloads.
                draggable={d.state === 'completed' && renaming !== d.id}
                onDragStart={(e) => {
                  e.preventDefault()
                  void api().invoke('downloads:drag', d.id)
                }}
                title={d.state === 'completed' && renaming !== d.id ? 'Drag the file into another app' : undefined}
                className={cx(ROW, d.state === 'completed' && renaming !== d.id && 'cursor-grab active:cursor-grabbing')}
              >
                {renaming === d.id ? (
                  <RenameForm
                    download={d}
                    onDone={() => {
                      setRenaming(null)
                      load()
                    }}
                  />
                ) : (
                  <>
                    <IconTile>{running(d) ? <Icon name="downloads" /> : <File size={18} />}</IconTile>
                    <div className={ROW_TEXT}>
                      <span className={cx(ROW_TITLE, failed && 'text-ink-2 line-through')}>{d.filename}</span>
                      {running(d) && (
                        <span aria-hidden className="my-1 block h-1.5 overflow-hidden rounded-xs bg-track">
                          <span className={cx('block h-full rounded-xs', d.state === 'paused' ? 'bg-outline' : 'bg-accent')} style={{ width: `${Math.max(2, (fraction ?? 0.3) * 100)}%` }} />
                        </span>
                      )}
                      <span className={cx(ROW_META, 'tabular-nums max-[720px]:whitespace-normal')}>{downloadLine(d)}</span>
                    </div>
                    {running(d) ? (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <IconButton label={d.openWhenDone ? 'Opens when it’s done' : 'Open when it’s done'} aria-pressed={!!d.openWhenDone} onClick={() => act(d.id, 'open-when-done')}>
                          <SquareArrowOutUpRight size={16} />
                        </IconButton>
                        {d.state === 'progressing' ? (
                          <IconButton label="Pause" onClick={() => act(d.id, 'pause')}>
                            <Icon name="pause" size={14} />
                          </IconButton>
                        ) : (
                          <IconButton label="Resume" onClick={() => act(d.id, 'resume')}>
                            <Icon name="play" size={14} />
                          </IconButton>
                        )}
                        <IconButton label="Cancel" onClick={() => act(d.id, 'cancel')}>
                          <X size={18} />
                        </IconButton>
                      </div>
                    ) : (
                      <RowButtons
                        kept={
                          d.state === 'completed' ? (
                            <Button size="sm" onClick={() => act(d.id, 'open')}>
                              Open
                            </Button>
                          ) : (
                            canRetryDownload(d) && (
                              <Button size="sm" onClick={() => act(d.id, 'retry')}>
                                Try again
                              </Button>
                            )
                          )
                        }
                      >
                        {d.state === 'completed' && (
                          <>
                            <IconButton size="sm" label="Rename" onClick={() => setRenaming(d.id)}>
                              <Pencil size={14} />
                            </IconButton>
                            <IconButton size="sm" label="Show in folder" onClick={() => act(d.id, 'show')}>
                              <FolderOpen size={16} />
                            </IconButton>
                          </>
                        )}
                        <IconButton size="sm" label="Remove from list" onClick={() => act(d.id, 'remove')}>
                          <X size={14} />
                        </IconButton>
                      </RowButtons>
                    )}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}
