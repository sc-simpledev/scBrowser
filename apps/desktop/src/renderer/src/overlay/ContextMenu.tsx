import { ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { cx, Icon, moveKeys, SearchMark } from '@scbrowser/ui'
import { MENU_POPUP, type MenuPopupState, type MenuRow, type PageRect } from '@scbrowser/shared'

const ROWS = '[role^="menuitem"]:not([aria-disabled="true"])'
/** How long the pointer rests on a row with more in it before that opens, so a pass over it on the way down doesn't. */
const SUBMENU_DELAY_MS = 160

/** Keeps a box of `size` inside `area`: past the right or bottom edge it goes the other way from `at`, as system menus do. It stays below the window's own buttons, which the system draws over anything here. */
function place(at: { x: number; y: number }, size: { width: number; height: number }, area: PageRect, flipFrom?: number): { x: number; y: number } {
  const edge = 4
  let x = at.x
  if (x + size.width > area.width - edge) x = Math.max(edge, (flipFrom ?? at.x) - size.width)
  let y = at.y
  if (y + size.height > area.height - edge) y = Math.max(edge, flipFrom === undefined && at.y - size.height >= edge ? at.y - size.height : area.height - edge - size.height)
  const { width, height } = MENU_POPUP.buttons
  return { x, y: x + size.width > area.width - width ? Math.max(height + edge, y) : y }
}

/**
 * A menu scTerra draws in place of the system's: the same rows, keys and submenus, in the look of
 * its own menus. The whole window is under it, so a click anywhere else only closes it.
 */
export function ContextMenu({ menu, origin }: { menu: MenuPopupState; origin: { x: number; y: number } }) {
  const [open, setOpen] = useState<number[]>([])
  const done = useRef(false)
  const pick = (id: number | null) => {
    if (done.current) return
    done.current = true
    void window.scbOverlay.invoke('overlay:menu-pick', menu.key, id)
  }

  useEffect(() => {
    // Leaving the window, or anything else taking the keys, closes it.
    const away = () => pick(null)
    window.addEventListener('blur', away)
    return () => window.removeEventListener('blur', away)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu.key])

  const area = { ...menu.area, x: menu.area.x - origin.x, y: menu.area.y - origin.y }
  return (
    <div
      className="absolute"
      style={{ left: area.x, top: area.y, width: area.width, height: area.height }}
      onMouseDown={(event) => event.target === event.currentTarget && pick(null)}
      onContextMenu={(event) => {
        event.preventDefault()
        if (event.target === event.currentTarget) pick(null)
      }}
    >
      <Panel name={menu.name ?? 'Menu'} rows={menu.rows} at={{ x: menu.x - menu.area.x, y: menu.y - menu.area.y }} area={area} depth={0} open={open} setOpen={setOpen} onPick={pick} autoFocus />
    </div>
  )
}

function Panel({
  name,
  rows,
  at,
  area,
  depth,
  open,
  setOpen,
  onPick,
  flipFrom,
  autoFocus,
  onBack,
  onEnter
}: {
  name: string
  rows: MenuRow[]
  at: { x: number; y: number }
  area: PageRect
  depth: number
  /** The submenu open at each depth, by its row's id. */
  open: number[]
  setOpen: (open: number[]) => void
  onPick: (id: number | null) => void
  /** For a submenu, the left edge of the row it came from: it opens to that side when there's no room to the right. */
  flipFrom?: number
  autoFocus?: boolean
  onBack?: () => void
  /** The pointer has come into this submenu, so the one it hangs from mustn't close it now. */
  onEnter?: () => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null)
  const [child, setChild] = useState<{ name: string; rows: MenuRow[]; at: { x: number; y: number }; flipFrom: number } | null>(null)
  const [focusChild, setFocusChild] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** The row the pointer last chose, until a key chooses another. */
  const pointed = useRef<number | null>(null)
  const marks = rows.some((row) => row.kind === 'checkbox' || row.kind === 'radio' || row.icon || row.place)
  const openId = open[depth]

  useLayoutEffect(() => {
    const box = panel.current
    if (!box) return
    setSpot(place(at, { width: box.offsetWidth, height: box.offsetHeight }, area, flipFrom))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, at.x, at.y, area.width, area.height])

  // Once it's placed, not each time it's placed again: every update to the overlay brings new rows
  // and so a new spot, and focusing the menu then would take the keys off the row they were on.
  const placed = spot !== null
  useEffect(() => {
    if (!placed || !autoFocus) return
    const first = depth > 0 ? panel.current?.querySelector<HTMLElement>(ROWS) : null
    ;(first ?? panel.current)?.focus()
  }, [placed, autoFocus, depth])

  useEffect(() => () => clearTimeout(timer.current), [])

  // A submenu closed from above takes its own with it.
  useEffect(() => {
    if (openId === undefined) setChild(null)
  }, [openId])

  const rowsOf = () => [...(panel.current?.querySelectorAll<HTMLElement>(ROWS) ?? [])]

  const openSub = (row: MenuRow, element: HTMLElement, focus: boolean) => {
    clearTimeout(timer.current)
    const box = element.getBoundingClientRect()
    setOpen([...open.slice(0, depth), row.id])
    setChild({ name: row.label, rows: row.rows ?? [], at: { x: box.right - area.x + MENU_POPUP.gap, y: box.top - area.y - MENU_POPUP.padding - 1 }, flipFrom: box.left - area.x - MENU_POPUP.gap })
    setFocusChild(focus)
  }

  const closeSub = () => {
    clearTimeout(timer.current)
    if (open.length > depth) setOpen(open.slice(0, depth))
    setChild(null)
  }

  const run = (row: MenuRow, element: HTMLElement, byKey: boolean) => {
    if (!row.enabled) return
    if (row.kind === 'submenu') return openSub(row, element, byKey)
    onPick(row.id)
  }

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    pointed.current = null
    const list = rowsOf()
    const at = list.indexOf(document.activeElement as HTMLElement)
    // The keys stay in the menu, as in the system's.
    if (event.key === 'Tab') return event.preventDefault()
    if (event.key === 'Escape' || (event.key === 'ArrowLeft' && depth > 0)) {
      event.preventDefault()
      event.stopPropagation()
      if (depth === 0) return onPick(null)
      return onBack?.()
    }
    const row = at >= 0 ? rows.find((one) => String(one.id) === list[at]!.dataset.id) : undefined
    if ((event.key === 'ArrowRight' && row?.kind === 'submenu') || ((event.key === 'Enter' || event.key === ' ') && row)) {
      event.preventDefault()
      event.stopPropagation()
      return run(row, list[at]!, true)
    }
    moveKeys(event, list)
  }

  return (
    <>
      <div
        ref={panel}
        role="menu"
        aria-label={name}
        tabIndex={-1}
        onKeyDown={keys}
        onMouseEnter={onEnter}
        onMouseLeave={() => (pointed.current = null)}
        className="sc-popup absolute flex flex-col overflow-y-auto p-1.5 outline-none"
        style={{
          left: spot?.x ?? at.x,
          top: spot?.y ?? at.y,
          minWidth: MENU_POPUP.minWidth,
          maxWidth: MENU_POPUP.maxWidth,
          maxHeight: area.height - 4 - (spot?.y ?? 4),
          visibility: spot ? 'visible' : 'hidden'
        }}
      >
        {rows.map((row) =>
          row.kind === 'separator' ? (
            <div key={row.id} role="separator" className="mx-2.5 my-1.5 h-px shrink-0 bg-soft" />
          ) : (
            <div
              key={row.id}
              data-id={row.id}
              role={row.kind === 'checkbox' ? 'menuitemcheckbox' : row.kind === 'radio' ? 'menuitemradio' : 'menuitem'}
              aria-checked={row.kind === 'checkbox' || row.kind === 'radio' ? Boolean(row.checked) : undefined}
              aria-label={row.label}
              aria-keyshortcuts={row.accelerator}
              aria-disabled={!row.enabled || undefined}
              aria-haspopup={row.kind === 'submenu' ? 'menu' : undefined}
              aria-expanded={row.kind === 'submenu' ? openId === row.id : undefined}
              tabIndex={-1}
              // A menu opening or scrolling under a still pointer fires mouse events too: only real movement counts.
              onMouseMove={(event) => {
                if (!row.enabled || pointed.current === row.id || (event.movementX === 0 && event.movementY === 0)) return
                pointed.current = row.id
                const element = event.currentTarget
                element.focus()
                clearTimeout(timer.current)
                if (row.kind === 'submenu') {
                  if (openId !== row.id) timer.current = setTimeout(() => openSub(row, element, false), SUBMENU_DELAY_MS)
                } else if (openId !== undefined) timer.current = setTimeout(closeSub, SUBMENU_DELAY_MS)
              }}
              onClick={(event) => run(row, event.currentTarget, false)}
              className={cx(
                'flex shrink-0 items-center gap-3 rounded-sm px-2.5 text-sm whitespace-nowrap outline-none',
                row.hint ? 'min-h-12 py-1' : 'h-9',
                row.enabled ? 'focus:bg-soft' : 'opacity-45',
                row.kind === 'submenu' && openId === row.id && 'bg-soft'
              )}
            >
              {marks && (
                <span aria-hidden className="flex size-4.5 shrink-0 items-center justify-center">
                  {row.place ? <SearchMark {...row.place} size={16} /> : row.icon ? <img src={row.icon} alt="" className="size-4" /> : row.checked ? <Icon name="tick" size={16} className="text-accent" /> : null}
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{row.label}</span>
                {row.hint && <span className="truncate text-xs leading-tight text-ink-2">{row.hint}</span>}
              </span>
              {row.accelerator && <span className="ml-8 shrink-0 text-xs text-ink-2 tabular-nums">{row.accelerator}</span>}
              {/* Its picture has the place a tick would, so the tick is at the end. */}
              {row.place && row.checked && <Icon name="tick" size={16} className="-mr-1 ml-6 shrink-0 text-accent" />}
              {row.kind === 'submenu' && <ChevronRight aria-hidden size={16} className="-mr-1 ml-6 shrink-0 text-ink-2" />}
            </div>
          )
        )}
      </div>
      {child && openId !== undefined && (
        <Panel
          key={openId}
          name={child.name}
          rows={child.rows}
          at={child.at}
          flipFrom={child.flipFrom}
          area={area}
          depth={depth + 1}
          open={open}
          setOpen={setOpen}
          onPick={onPick}
          autoFocus={focusChild}
          // Crossing a row on the way down to the submenu set it to close; reaching it keeps it.
          onEnter={() => clearTimeout(timer.current)}
          onBack={() => {
            const from = panel.current?.querySelector<HTMLElement>(`[data-id="${openId}"]`)
            closeSub()
            from?.focus()
          }}
        />
      )}
    </>
  )
}
