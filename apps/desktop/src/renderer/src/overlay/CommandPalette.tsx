import { Search } from 'lucide-react'
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import { cx, Keys } from '@scbrowser/ui'
import { comboLabel, matchPalette, PALETTE_POPUP, shortcutLabel } from '@scbrowser/shared'
import { isComposing } from '../shared/composing'

const ROW_HEIGHT = 40

export function CommandPalette({ x, y, recent, skills, hidden, keys }: { x: number; y: number; recent: string[]; skills: { id: string; name: string }[]; hidden: string[]; keys: Record<string, string> }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()
  const byKeyboard = useRef(false)
  const commands = useMemo(() => matchPalette(query, { recent, skills, hidden }), [query, recent, skills, hidden])

  /** `back` for Escape, which gives the keys to what had them. A press somewhere else has them already. */
  const close = (back: boolean) => void window.scbOverlay.invoke('overlay:palette-close', back)
  const run = (id: string | undefined) => {
    if (id) void window.scbOverlay.invoke('overlay:palette-run', id)
  }

  useEffect(() => {
    inputRef.current?.focus()
    const away = () => close(false)
    window.addEventListener('blur', away)
    return () => window.removeEventListener('blur', away)
  }, [])

  // Only the keyboard scrolls the list: following the pointer would move rows out from under it.
  useEffect(() => {
    if (byKeyboard.current) listRef.current?.querySelector(`[data-item="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  // With the box empty, the commands used most lead, under their own heading.
  const favourites = query.trim() ? 0 : commands.filter((command) => recent.includes(command.id)).length

  return (
    <div
      role="dialog"
      aria-label="Command palette"
      className="sc-popup sc-tooltip absolute flex flex-col overflow-hidden"
      style={{ left: x, top: y, width: PALETTE_POPUP.width, maxWidth: `calc(100vw - ${x + PALETTE_POPUP.inset}px)`, height: PALETTE_POPUP.height, maxHeight: `calc(100vh - ${y + PALETTE_POPUP.inset}px)` }}
    >
      <Search aria-hidden size={18} className="pointer-events-none absolute top-4.25 left-4.5 text-ink-2" />
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded
        // The keys stay here, so a screen reader is told which command the arrows are on.
        aria-controls={listId}
        aria-activedescendant={commands.length > 0 ? `${listId}-${selected}` : undefined}
        aria-label="Type a command"
        placeholder="Type a command"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setSelected(0)
        }}
        onKeyDown={(e) => {
          if (isComposing(e)) return
          if (e.key === 'Escape') close(true)
          if (e.key === 'Enter') run(commands[selected]?.id)
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            byKeyboard.current = true
            if (commands.length > 0) {
              setSelected((selected + (e.key === 'ArrowDown' ? 1 : -1) + commands.length) % commands.length)
            }
          }
        }}
        className="h-13 shrink-0 bg-transparent pr-4 pl-12 text-md text-ink outline-none"
      />
      <ul ref={listRef} id={listId} role="listbox" aria-label="Commands" className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto p-1.5">
        {commands.length === 0 && <li className="px-3 py-2 text-ink-2">No matching commands.</li>}
        {commands.map((command, index) => (
          <Fragment key={command.id}>
          {favourites > 0 && (index === 0 || index === favourites) && (
            <li role="presentation" className={cx('px-3 pb-1 text-xs text-ink-2', index === 0 ? 'pt-1.5' : 'pt-2.5')}>
              {index === 0 ? 'Used often' : 'All commands'}
            </li>
          )}
          <li
            role="option"
            id={`${listId}-${index}`}
            data-item={index}
            aria-selected={index === selected}
            style={{ height: ROW_HEIGHT }}
            // Rows sliding under a still pointer fire mouse events too; only real movement counts.
            onMouseMove={(e) => {
              if (e.movementX === 0 && e.movementY === 0) return
              byKeyboard.current = false
              setSelected(index)
            }}
            onClick={() => run(command.id)}
            className={cx('flex items-center justify-between rounded-sm px-3', index === selected && 'bg-soft')}
          >
            <span className="min-w-0 truncate">{command.label}</span>
            {(() => {
              // The key as the person has it now, when it's one they can change.
              const platform = window.scbOverlay.platform
              const key = command.id in keys ? keys[command.id] && comboLabel(keys[command.id]!, platform) : command.shortcut && shortcutLabel(command.shortcut, platform)
              return key ? <Keys label={key} /> : null
            })()}
            {command.setting && <span className="text-xs text-ink-2">Setting</span>}
            {command.ai && <span className="text-xs text-ink-2">AI</span>}
          </li>
          </Fragment>
        ))}
      </ul>
    </div>
  )
}
