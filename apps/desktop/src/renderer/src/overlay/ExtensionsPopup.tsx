import { EllipsisVertical, Pin, PinOff, Puzzle, Store } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cx, Icon } from '@scbrowser/ui'
import { EXTENSIONS_POPUP, type ExtensionsPopupState } from '@scbrowser/shared'
import { rowKeys } from '../shared/rowKeys'

const act = (action: 'open' | 'pin' | 'menu' | 'store' | 'manage', id = '', x = 0, y = 0) => void window.scbOverlay.invoke('overlay:extensions-action', action, id, x, y)
const close = (back: boolean) => void window.scbOverlay.invoke('overlay:extensions-close', back)

const ROW = 'flex h-10 w-full min-w-0 items-center gap-3 rounded-sm px-2.5 text-left transition-colors hover:bg-soft'
const SMALL = 'grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover'

/** The list hanging from the toolbar's Extensions button. Picking one opens its page right below. */
export function ExtensionsPopup({ popup, x, y }: { popup: ExtensionsPopupState; x: number; y: number }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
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
  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-label="Extensions"
      onKeyDown={rowKeys}
      className="sc-popup sc-tooltip absolute flex flex-col overflow-hidden p-1.5 outline-none"
      style={{ left: x, top: y, width: EXTENSIONS_POPUP.width, height: popup.height }}
    >
      <ul aria-label="Installed extensions" className="min-h-0 flex-1 overflow-y-auto">
        {popup.rows.length === 0 && <li className="px-2.5 py-2 text-ink-2">No extensions yet.</li>}
        {popup.rows.map((row) => (
          <li key={row.id} data-row="" className="flex items-center gap-0.5">
            <button type="button" onClick={() => act('open', row.id)} className={cx(ROW, 'flex-1')}>
              {row.icon ? <img src={row.icon} alt="" className="size-4.5 shrink-0" /> : <Puzzle aria-hidden size={18} className="shrink-0 text-ink-nav" />}
              <span className="truncate">{row.name}</span>
            </button>
            {row.hasAction && (
              <button type="button" aria-label={`${row.pinned ? 'Unpin' : 'Pin'} ${row.name}`} title={row.pinned ? 'Unpin from the toolbar' : 'Pin to the toolbar'} onClick={() => act('pin', row.id)} className={SMALL}>
                {row.pinned ? <Pin aria-hidden size={16} className="fill-current text-accent-ink" /> : <PinOff aria-hidden size={16} />}
              </button>
            )}
            <button
              type="button"
              aria-label={`More for ${row.name}`}
              onClick={(e) => act('menu', row.id, popup.x + e.currentTarget.offsetLeft, popup.y + e.currentTarget.getBoundingClientRect().bottom - y)}
              className={SMALL}
            >
              <EllipsisVertical aria-hidden size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="relative mt-1.5 shrink-0 pt-1.5 before:absolute before:inset-x-2.5 before:top-0 before:h-px before:bg-soft">
        <button type="button" data-row="" onClick={() => act('store')} className={ROW}>
          <Store aria-hidden size={18} className="shrink-0 text-ink-nav" />
          Get more extensions
        </button>
        <button type="button" data-row="" onClick={() => act('manage')} className={ROW}>
          <Icon name="settings" className="text-ink-nav" />
          Manage extensions
        </button>
      </div>
    </div>
  )
}
