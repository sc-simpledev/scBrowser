import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { cx } from '../cx'
import { Icon } from './Icon'

/** Closes something open when the pointer goes down outside `ref`, or on Escape, which `onClose` is told of so it can give the keys back to what opened it. */
export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: (escaped: boolean) => void, active = true) {
  useEffect(() => {
    if (!active) return
    const away = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose(false)
    }
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose(true)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', escape, true)
    }
  }, [ref, onClose, active])
}

const ITEMS = '[role^="menuitem"]:not([disabled]),[role="option"]:not([aria-disabled="true"])'

/** Up and down (and Home and End) move between a menu's rows, wrapping round. */
export function menuKeys(event: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ITEMS)]
  if (rows.length === 0) return
  event.preventDefault()
  const at = rows.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : event.key === 'ArrowDown' ? (at + 1) % rows.length : at <= 0 ? rows.length - 1 : at - 1
  rows[next]!.focus()
}

/**
 * The arrow keys, Home and End in a set of choices (`role="radiogroup"`): each moves to a choice and picks
 * it, as in any set of radio buttons. Only the picked one, or the first, is a Tab stop (`tabIndex`).
 */
export function radioKeys(event: KeyboardEvent<HTMLElement>) {
  const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight'
  if (!forward && !['ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key) || event.ctrlKey || event.altKey || event.metaKey) return
  const choices = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])')]
  const at = choices.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  event.preventDefault()
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : (at + (forward ? 1 : -1) + choices.length) % choices.length
  choices[next]!.focus()
  choices[next]!.click()
}

/** The floating box every menu and picker sits in. */
export function MenuPanel({ label, role = 'menu', className, style, children }: { label: string; role?: 'menu' | 'dialog' | 'listbox'; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <div role={role} aria-label={label} tabIndex={-1} onKeyDown={menuKeys} style={style} className={cx('sc-popup z-30 flex flex-col p-1.5 outline-none', className)}>
      {children}
    </div>
  )
}

export interface MenuTriggerProps {
  'aria-haspopup': 'menu'
  'aria-expanded': boolean
  onClick: () => void
}

/**
 * A button and the menu it opens below or above it. Rows move with the arrow keys; Escape or a
 * click elsewhere closes it. Pass `open` and `onOpenChange` to open it from outside as well.
 */
export function Menu({
  label,
  trigger,
  align = 'start',
  placement = 'below',
  width = 'w-72',
  className,
  open: shown,
  onOpenChange,
  children
}: {
  label: string
  trigger: (props: MenuTriggerProps) => ReactNode
  align?: 'start' | 'end'
  placement?: 'below' | 'above'
  width?: string
  className?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: (close: () => void) => ReactNode
}) {
  const [own, setOwn] = useState(false)
  const open = shown ?? own
  const ref = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const set = useCallback(
    (next: boolean) => {
      setOwn(next)
      onOpenChange?.(next)
    },
    [onOpenChange]
  )
  // The keys were in the menu, which is about to go: its button has them again, rather than nothing on the
  // page. After a click on a row they stay where they were, or that button would show its tooltip.
  const dismiss = useCallback(
    (escaped: boolean) => {
      if (escaped || panel.current?.querySelector(':focus-visible')) ref.current?.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus()
      set(false)
    },
    [set]
  )
  const close = useCallback(() => dismiss(false), [dismiss])
  useDismiss(ref, dismiss, open)
  // Where its own side has no room, as a box in the middle of an empty page, it opens the other way
  // if it fits there, or else on the roomier side, scrolling within the room there is.
  const [side, setSide] = useState(placement)
  const [room, setRoom] = useState<number | null>(null)
  useLayoutEffect(() => {
    setSide(placement)
    setRoom(null)
    if (!open) return
    const box = panel.current?.getBoundingClientRect()
    const anchor = ref.current?.getBoundingClientRect()
    if (!box || !anchor) return
    // The page's own edge, or that of whatever scrolls around it, which would cut the menu off.
    let edge = ref.current!.parentElement
    while (edge && !/auto|scroll|hidden/.test(getComputedStyle(edge).overflowY)) edge = edge.parentElement
    const around = edge?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight }
    const spare = { above: anchor.top - Math.max(0, around.top) - 12, below: Math.min(window.innerHeight, around.bottom) - anchor.bottom - 12 }
    if (box.height <= spare[placement]) return
    const other = placement === 'above' ? 'below' : 'above'
    const roomier = box.height <= spare[other] || spare[other] > spare[placement] ? other : placement
    setSide(roomier)
    if (box.height > spare[roomier]) setRoom(Math.max(120, spare[roomier]))
  }, [open, placement])
  // The panel takes focus so the arrow keys work at once, without ringing its first row.
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('[role="menu"],[role="dialog"]')?.focus({ preventScroll: true })
  }, [open])
  return (
    <div ref={ref} className={cx('relative', className)}>
      {trigger({ 'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => set(!open) })}
      {open && (
        <div ref={panel} className={cx('absolute z-30', side === 'below' ? 'top-full mt-1' : 'bottom-full mb-1.5', align === 'start' ? 'left-0' : 'right-0')}>
          <MenuPanel label={label} className={cx(width, 'max-h-[min(32rem,70vh)] overflow-y-auto')} style={room === null ? undefined : { maxHeight: room }}>
            {children(close)}
          </MenuPanel>
        </div>
      )}
    </div>
  )
}

/** One row: an optional icon, the words, a quieter line under them, and a tick when it's the chosen one. */
export function MenuItem({
  icon,
  label,
  hint,
  disabled,
  danger,
  checked,
  trailing,
  title,
  href,
  current,
  onClick
}: {
  icon?: ReactNode
  label: ReactNode
  hint?: ReactNode
  disabled?: boolean
  danger?: boolean
  /** Makes it one of a set of choices, ticked when chosen. */
  checked?: boolean
  trailing?: ReactNode
  title?: string
  /** Goes to a page, so it's a link: it can be opened in a tab of its own as any other can. */
  href?: string
  /** That page is the one open. */
  current?: boolean
  onClick?: () => void
}) {
  const className = cx(
    'flex min-h-9 w-full shrink-0 items-center gap-3 rounded-sm px-2.5 py-1.5 text-left text-sm outline-none transition-colors',
    'focus-visible:bg-soft',
    href ? 'hover:bg-soft' : 'enabled:hover:bg-soft disabled:opacity-45',
    danger ? 'text-danger' : 'text-ink',
    current && 'font-semibold'
  )
  const inside = (
    <>
      {icon && <span className={cx('flex size-4.5 shrink-0 items-center justify-center', danger ? 'text-danger' : 'text-ink-nav')}>{icon}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{label}</span>
        {hint && <span className="text-xs leading-tight text-ink-2">{hint}</span>}
      </span>
      {trailing}
      {(checked || current) && <Icon name="tick" size={16} className="shrink-0 text-accent" />}
    </>
  )
  if (href)
    return (
      <a href={href} role="menuitem" aria-current={current ? 'page' : undefined} title={title} onClick={onClick} className={className}>
        {inside}
      </a>
    )
  return (
    <button type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked} disabled={disabled} title={title} onClick={onClick} className={className}>
      {inside}
    </button>
  )
}

/** A small heading over a group of rows. */
export const MenuLabel = ({ children }: { children: ReactNode }) => <p className="px-2.5 pt-2 pb-1 text-xs text-ink-2">{children}</p>

export const MenuSeparator = () => <div role="separator" className="mx-2.5 my-1.5 h-px shrink-0 bg-soft" />
