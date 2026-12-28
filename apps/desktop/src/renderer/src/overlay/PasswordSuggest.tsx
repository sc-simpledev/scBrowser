import { useEffect, useRef } from 'react'
import { Icon, menuKeys } from '@scbrowser/ui'
import { KeyRound, LockKeyhole, Settings, UserRound } from 'lucide-react'
import { PASSWORD_SUGGEST, passwordSuggestHeight, type PasswordSuggestState } from '@scbrowser/shared'

const pick = (choice: string) => void window.scbOverlay.invoke('overlay:password-suggest', choice)

const ROW = 'flex w-full min-w-0 items-center gap-3 rounded-sm px-2.5 text-left transition-colors hover:bg-soft focus-visible:bg-soft focus-visible:outline-none'

/**
 * Hangs under a sign-in field the person has clicked. Usernames show; passwords never reach this
 * view, as the main process fills the page itself once a row is picked.
 */
export function PasswordSuggest({ suggest, x, y }: { suggest: PasswordSuggestState; x: number; y: number }) {
  const shown = suggest.logins.slice(0, PASSWORD_SUGGEST.maxRows)
  const row = { height: PASSWORD_SUGGEST.rowHeight }
  const list = useRef<HTMLDivElement>(null)
  // The page keeps the keys as it opens. Down in the field brings them here, to the first row.
  useEffect(() => {
    if (suggest.keys) list.current?.querySelector<HTMLElement>('[role="option"]')?.focus()
  }, [suggest.keys])
  return (
    <div
      ref={list}
      onKeyDown={(event) => (event.key === 'Escape' ? pick('close') : menuKeys(event))}
      role="listbox"
      aria-label={`Saved passwords for ${suggest.host}`}
      className="sc-popup sc-tooltip absolute flex flex-col overflow-hidden p-1.5"
      style={{ left: x, top: y, width: suggest.width, height: passwordSuggestHeight(suggest) }}
    >
      {suggest.locked ? (
        <button type="button" role="option" aria-selected={false} style={row} className={ROW} onClick={() => pick('unlock')}>
          <LockKeyhole aria-hidden size={18} className="shrink-0 text-ink-nav" />
          <span className="truncate">Unlock passwords to fill</span>
        </button>
      ) : (
        <>
          {shown.map((login) => (
            <button key={login.id} type="button" role="option" aria-selected={false} style={row} className={ROW} onClick={() => pick(`login:${login.id}`)}>
              <UserRound aria-hidden size={18} className="shrink-0 text-ink-nav" />
              <span className="min-w-0 flex-1 truncate">{login.username || 'No username'}</span>
              <span aria-hidden className="shrink-0 font-mono text-xs tracking-[0.1em] text-ink-2">••••••</span>
            </button>
          ))}
          {suggest.generate && (
            <button type="button" role="option" aria-selected={false} style={row} className={ROW} onClick={() => pick('generate')}>
              <KeyRound aria-hidden size={18} className="shrink-0 text-ink-nav" />
              <span className="truncate">Use a strong password</span>
            </button>
          )}
        </>
      )}
      <div className="relative mt-auto flex shrink-0 items-center gap-1 pt-1.5 before:absolute before:inset-x-2.5 before:top-1 before:h-px before:bg-soft" style={{ height: PASSWORD_SUGGEST.footer }}>
        <Icon name="passwords" size={14} className="ml-2.5 text-ink-2" />
        <span className="min-w-0 flex-1 truncate text-xs text-ink-2">scTerra passwords · {suggest.host}</span>
        <button type="button" aria-label="Manage passwords" title="Manage passwords" onClick={() => pick('manage')} className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover">
          <Settings aria-hidden size={14} />
        </button>
        <button type="button" onClick={() => pick('close')} className="h-7 shrink-0 rounded-sm px-2 text-xs text-ink-nav transition-colors hover:bg-hover">
          Close
        </button>
      </div>
    </div>
  )
}
