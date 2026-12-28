import { ArrowDownToLine, Copy, File, FolderOpen, Pause, Play, RotateCw, SquareArrowOutUpRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cx } from '@scbrowser/ui'
import { canRetryDownload, DOWNLOADS_POPUP, downloadLine, downloadsForAll, downloadsPopupHeight, isPictureFile, type DownloadAction, type DownloadInfo, type DownloadsPopupState } from '@scbrowser/shared'
import { rowKeys } from '../shared/rowKeys'

const act = (id: string, action: DownloadAction) => void window.scbOverlay.invoke('overlay:downloads-action', id, action)
const close = (back: boolean) => void window.scbOverlay.invoke('overlay:downloads-close', back)

/** The panel opens by itself when a page starts a download, over that page: a click it lured there mustn't open the file. */
const ARM_DELAY_MS = 500

const SMALL = 'grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover'

function Row({ download, preview, armed }: { download: DownloadInfo; preview?: string; armed: boolean }) {
  const running = download.state === 'progressing' || download.state === 'paused'
  const done = download.state === 'completed'
  const fraction = download.totalBytes > 0 ? Math.min(1, download.receivedBytes / download.totalBytes) : null
  return (
    <li
      data-row=""
      className="group flex items-center gap-3 rounded-md px-2.5 hover:bg-soft"
      style={{ height: DOWNLOADS_POPUP.row }}
      // A finished file can be dragged out, into a folder, an email or a chat.
      draggable={done}
      onDragStart={(e) => {
        e.preventDefault()
        void window.scbOverlay.invoke('overlay:downloads-drag', download.id)
      }}
    >
      <button
        type="button"
        disabled={!done || !armed}
        onClick={() => act(download.id, 'open')}
        title={done ? `Open ${download.filename}` : undefined}
        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
      >
        <span aria-hidden className={cx('grid size-9 shrink-0 place-items-center overflow-hidden rounded-sm', running ? 'bg-accent-soft text-on-accent-soft' : 'bg-soft text-on-accent-soft group-hover:bg-soft-hover')}>
          {running ? (
            <ArrowDownToLine size={18} />
          ) : preview ? (
            <img src={preview} alt="" draggable={false} data-testid="download-preview" className={isPictureFile(download.filename) ? 'size-full object-cover' : 'size-5 object-contain'} />
          ) : (
            <File size={18} />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cx('truncate text-sm', download.state === 'cancelled' || download.state === 'interrupted' ? 'text-ink-2 line-through' : 'text-ink')}>{download.filename}</span>
          {running && (
            <span role="progressbar" aria-label={`${download.filename} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)} className="block h-1 overflow-hidden rounded-full bg-track">
              <span className={cx('block h-full rounded-full', download.state === 'paused' ? 'bg-outline' : 'bg-accent', fraction === null && 'sc-indeterminate w-1/3')} style={fraction === null ? undefined : { width: `${Math.max(2, fraction * 100)}%` }} />
            </span>
          )}
          <span className="truncate text-xs text-ink-2 tabular-nums">{downloadLine(download)}</span>
        </span>
      </button>
      <span className="flex shrink-0 items-center">
        {running && (
          <button
            type="button"
            aria-label={`Open ${download.filename} when it's done`}
            aria-pressed={!!download.openWhenDone}
            title={download.openWhenDone ? 'Opens when it’s done' : 'Open when it’s done'}
            disabled={!armed}
            onClick={() => act(download.id, 'open-when-done')}
            className={cx(SMALL, download.openWhenDone ? 'bg-accent-soft text-on-accent-soft' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
          >
            <SquareArrowOutUpRight size={16} />
          </button>
        )}
        {download.state === 'progressing' && (
          <button type="button" aria-label={`Pause ${download.filename}`} onClick={() => act(download.id, 'pause')} className={SMALL}>
            <Pause size={16} />
          </button>
        )}
        {download.state === 'paused' && (
          <button type="button" aria-label={`Resume ${download.filename}`} onClick={() => act(download.id, 'resume')} className={SMALL}>
            <Play size={16} />
          </button>
        )}
        {running && (
          <button type="button" aria-label={`Cancel ${download.filename}`} onClick={() => act(download.id, 'cancel')} className={SMALL}>
            <X size={16} />
          </button>
        )}
        {done && isPictureFile(download.filename) && (
          <button type="button" aria-label={`Copy ${download.filename}`} title="Copy picture" onClick={() => act(download.id, 'copy-image')} className={cx(SMALL, 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}>
            <Copy size={16} />
          </button>
        )}
        {done && (
          <button type="button" aria-label={`Show ${download.filename} in its folder`} title="Show in folder" onClick={() => act(download.id, 'show')} className={cx(SMALL, 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}>
            <FolderOpen size={16} />
          </button>
        )}
        {canRetryDownload(download) && (
          <button type="button" aria-label={`Try ${download.filename} again`} title="Try again" onClick={() => act(download.id, 'retry')} className={SMALL}>
            <RotateCw size={16} />
          </button>
        )}
        {download.state === 'interrupted' && (
          <button type="button" aria-label={`Remove ${download.filename} from the list`} onClick={() => act(download.id, 'remove')} className={SMALL}>
            <X size={16} />
          </button>
        )}
      </span>
    </li>
  )
}

/**
 * The downloads panel under the toolbar's button, as in Firefox: it opens by itself when a download
 * starts, shows how each is going, and opens the file or its folder when done.
 */
export function DownloadsPanel({ popup, x, y }: { popup: DownloadsPopupState; x: number; y: number }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), ARM_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Only within this view: a panel that opened by itself leaves the page its keys.
    root.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close(true)
    const away = () => close(false)
    window.addEventListener('blur', away)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('blur', away)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  const running = popup.items.filter((item) => item.state === 'progressing' || item.state === 'paused').length
  // With two or more going, all of them pause or resume at once, older ones out of sight too (1.1.7).
  const every = downloadsForAll(popup.items, 'pause').length >= 2 ? (['Pause all', 'pause'] as const) : downloadsForAll(popup.items, 'resume').length >= 2 ? (['Resume all', 'resume'] as const) : null
  return (
    <div ref={root} tabIndex={-1} role="dialog" aria-label="Downloads" onKeyDown={rowKeys} className="sc-popup sc-tooltip absolute flex flex-col overflow-hidden outline-none" style={{ left: x, top: y, width: DOWNLOADS_POPUP.width, height: downloadsPopupHeight(popup) }}>
      <header className="flex shrink-0 items-center gap-2.5 px-4" style={{ height: DOWNLOADS_POPUP.header }}>
        <span className="text-md font-semibold">Downloads</span>
        {/* The count gives way to the buttons: there's room for one or the other. */}
        {running > 0 && !every && <span className="whitespace-nowrap text-xs text-ink-2">{running} in progress</span>}
        {every && (
          <button type="button" onClick={() => void window.scbOverlay.invoke('overlay:downloads-every', every[1])} className="h-8 whitespace-nowrap rounded-sm px-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-hover">
            {every[0]}
          </button>
        )}
        {popup.items.some((item) => item.state !== 'progressing' && item.state !== 'paused') && (
          <button type="button" onClick={() => void window.scbOverlay.invoke('overlay:downloads-clear')} className="ml-auto h-8 whitespace-nowrap rounded-sm px-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-hover">
            Clear finished
          </button>
        )}
        <button type="button" aria-label="Close downloads" onClick={() => close(true)} className={cx(SMALL, '-mr-1.5', !popup.items.some((item) => item.state !== 'progressing' && item.state !== 'paused') && 'ml-auto')}>
          <X size={16} />
        </button>
      </header>
      {popup.items.length === 0 ? (
        <p className="flex flex-1 items-center justify-center px-6 text-center text-sm text-ink-2">Files you download show here with their progress.</p>
      ) : (
        <ul aria-label="Recent downloads" className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto p-1">
          {popup.items.map((download) => (
            <Row key={download.id} download={download} preview={popup.previews?.[download.id]} armed={armed} />
          ))}
        </ul>
      )}
      <button type="button" data-row="" onClick={() => void window.scbOverlay.invoke('overlay:downloads-all')} className="flex shrink-0 items-center justify-center bg-panel text-sm font-semibold text-accent-ink transition-colors hover:bg-soft" style={{ height: DOWNLOADS_POPUP.footer }}>
        Show all downloads
      </button>
    </div>
  )
}
