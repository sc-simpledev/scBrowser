import { ChevronDown, ChevronRight, Plus, Search, type LucideIcon } from 'lucide-react'
import { type InputHTMLAttributes, type ReactNode } from 'react'
import { cx, Icon, type IconName } from '@scbrowser/ui'
import { isComposing } from '../shared/composing'

/**
 * The assistant's own sidebar, for chats and for Terra Code's sessions: the same parts as the sidebar
 * beside every other sc:// page (`sc-nav-item`), a little wider as chats have longer names.
 */
export function SideColumn({ head, foot = true, children }: { /** The mode switch and the fold button, at the very top. */ head?: ReactNode; foot?: boolean; children: ReactNode }) {
  return (
    <div className="flex w-66 shrink-0 flex-col bg-sidebar">
      {head}
      {children}
      {foot && (
        <div className="shrink-0 px-3 py-3">
          <a href="sc://settings/" className="sc-nav-item">
            <Icon name="settings" />
            Settings
          </a>
        </div>
      )}
    </div>
  )
}

/** The first thing in it: starts a new chat or session. */
export function NewRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="sc-nav-item w-full shrink-0 text-left font-semibold">
      <Plus aria-hidden size={18} className="shrink-0" />
      {label}
    </button>
  )
}

/** A place or a tool above the list: Projects, Artifacts, All sessions. */
export function SideRow({ icon, label, active, trailing, onClick }: { icon: IconName | LucideIcon; label: string; active?: boolean; trailing?: ReactNode; onClick: () => void }) {
  const Drawn = icon
  return (
    <button type="button" aria-current={active ? 'page' : undefined} onClick={onClick} className="sc-nav-item w-full shrink-0 text-left">
      {typeof Drawn === 'string' ? <Icon name={Drawn} /> : <Drawn aria-hidden size={18} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  )
}

/** The search over the list, a row like the others until it's typed in. */
export function SideSearch({ label, value, onChange, onClear, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { label: string; value: string; onChange: (value: string) => void; onClear?: () => void }) {
  return (
    <label className="sc-nav-item shrink-0 cursor-text focus-within:bg-raised focus-within:outline-2 focus-within:outline-focus-ring">
      <Search aria-hidden size={18} className="shrink-0" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !value) return
          e.stopPropagation()
          onChange('')
          onClear?.()
        }}
        className="min-w-0 flex-1 bg-transparent text-ink outline-none"
        {...rest}
      />
    </label>
  )
}

/** The quiet name over some of the list, such as a day. With `onToggle` it folds what's under it. */
export function SideLabel({ children, open, onToggle, trailing, title }: { children: ReactNode; open?: boolean; onToggle?: () => void; trailing?: ReactNode; title?: string }) {
  if (!onToggle) return <h3 className="sc-nav-label text-xs! leading-normal! font-regular! tracking-normal!">{children}</h3>
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <button type="button" aria-expanded={open} title={title} onClick={onToggle} className="sc-nav-label flex w-full items-center gap-1.5 text-left hover:text-ink">
      <span className="min-w-0 truncate">{children}</span>
      <Chevron aria-hidden size={14} className="shrink-0" />
      <span className="flex-1" />
      {trailing}
    </button>
  )
}

/** One chat or session: the whole row opens it, with its buttons over the end while it's pointed at. */
export function SideItem({ href, title, current, open, before, after, children, buttons }: { href: string; title?: string; current: boolean; /** One of its menus is open. */ open?: boolean; before?: ReactNode; /** Stands at the row's end until its buttons show. */ after?: ReactNode; children: ReactNode; buttons: ReactNode }) {
  return (
    <li className="group relative">
      <a href={href} title={title} aria-current={current ? 'page' : undefined} className={cx('sc-nav-item gap-2! pr-2!', open && !current && 'bg-soft')}>
        {before}
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {after && <span className={cx('shrink-0 text-xs font-regular text-ink-2 tabular-nums group-focus-within:invisible group-hover:invisible', open && 'invisible')}>{after}</span>}
      </a>
      {/* On the row's own fill, so its name stops where they begin. */}
      <span
        className={cx(
          'absolute inset-y-1 right-1 flex items-center rounded-sm pl-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100',
          current ? 'bg-accent-soft' : 'bg-soft',
          open && 'opacity-100'
        )}
      >
        {buttons}
      </span>
    </li>
  )
}

/** A chat's or session's own name, typed over its row. Nothing changed gives `undefined`; emptied gives null, back to its first message. */
export function RenameBox({ label, value, className, onDone }: { label: string; value: string; className?: string; onDone: (name: string | null | undefined) => void }) {
  return (
    <input
      aria-label={label}
      autoFocus
      defaultValue={value}
      maxLength={80}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim()
        onDone(next === value ? undefined : next || null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isComposing(e)) e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = value
          e.currentTarget.blur()
        }
      }}
      className={cx('sc-input h-9! rounded-md! px-3!', className)}
    />
  )
}
