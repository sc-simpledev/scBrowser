import { useEffect, useRef, useState } from 'react'
import { Button, Tick } from '@scbrowser/ui'
import { CLEANUP_POPUP, type CleanupPopupState } from '@scbrowser/shared'
import { rowKeys } from '../shared/rowKeys'

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host || url : url)

/** Tabs suggested for closing. Nothing closes until the person says so. */
export function CleanupPopup({ cleanup, x, y }: { cleanup: CleanupPopupState; x: number; y: number }) {
  const [kept, setKept] = useState<number[]>([])
  const closeButton = useRef<HTMLButtonElement>(null)
  const count = cleanup.rows.length - kept.length
  const dismiss = () => void window.scbOverlay.invoke('overlay:cleanup', null)
  useEffect(() => closeButton.current?.focus(), [])

  return (
    <div
      role="dialog"
      aria-label="Clean up tabs"
      className="sc-popup sc-tooltip absolute flex flex-col overflow-hidden"
      style={{ left: x, top: y, width: CLEANUP_POPUP.width, maxWidth: `calc(100vw - ${x + CLEANUP_POPUP.inset}px)`, maxHeight: `min(${CLEANUP_POPUP.height}px, 100vh - ${y + CLEANUP_POPUP.inset}px)` }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') return dismiss()
        rowKeys(e)
      }}
    >
      <header className="shrink-0 px-4 pt-4 pb-2">
        <h2 className="text-lg">Clean up tabs</h2>
        <p className="text-sm text-ink-2">These look finished with. Untick any you want to keep.</p>
      </header>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        {cleanup.rows.map((row) => {
          const on = !kept.includes(row.id)
          return (
            <li key={row.id}>
              <button
                type="button"
                data-row=""
                role="checkbox"
                aria-checked={on}
                onClick={() => setKept(on ? [...kept, row.id] : kept.filter((id) => id !== row.id))}
                className="flex h-13 w-full items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-soft"
              >
                <Tick checked={on} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{row.title}</span>
                  <span className="block truncate text-xs text-ink-2">{hostOf(row.url)}</span>
                </span>
                <span className="shrink-0 text-xs text-ink-2">{row.reason}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <footer className="flex h-15 shrink-0 items-center justify-end gap-2 px-4">
        <Button size="sm" onClick={dismiss}>Cancel</Button>
        <Button
          ref={closeButton}
          size="sm"
          variant="primary"
          disabled={count === 0}
          onClick={() => void window.scbOverlay.invoke('overlay:cleanup', cleanup.rows.flatMap(({ id }) => (kept.includes(id) ? [] : [id])))}
        >
          Close {count} {count === 1 ? 'tab' : 'tabs'}
        </Button>
      </footer>
    </div>
  )
}
