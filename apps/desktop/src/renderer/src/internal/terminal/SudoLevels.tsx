import { useEffect, useState } from 'react'
import { Button, cx, Icon, Input, RadioGroup } from '@scbrowser/ui'
import { runsThroughHelper, TERMINAL_SUDO_LEVELS, TERMINAL_SUDO_TEXT, type TerminalSudo, type TerminalSudoState } from '@scbrowser/shared'
import { api } from '../api'

/** Where sudo stands in scTerminal, kept fresh for whatever shows it. */
export function useTerminalSudo(): [TerminalSudoState | null, (next: TerminalSudoState) => void] {
  const [state, setState] = useState<TerminalSudoState | null>(null)
  useEffect(() => {
    let live = true
    const read = () => void api().invoke('terminal:sudo-state').then((next) => live && setState(next), () => undefined)
    read()
    // Remember admin rights may have changed in another tab since.
    addEventListener('focus', read)
    return () => {
      live = false
      removeEventListener('focus', read)
    }
  }, [])
  return [state, setState]
}

/** The short name of a level, for scTerminal's header. */
export const sudoChipLabel = (level: TerminalSudo) => ({ system: 'sudo: your computer’s', ask: 'sudo: asks y/N', password: 'sudo: scTerminal password', allow: 'sudo: no questions', off: 'sudo: off' })[level]

/**
 * How sudo works in scTerminal, one choice at a time. The helper's levels need Remember admin
 * rights, and each change to them asks for the administrator's password (Linux's own window).
 */
export function SudoLevels({ state, onChange, compact = false }: { state: TerminalSudoState; onChange: (next: TerminalSudoState) => void; compact?: boolean }) {
  const [busy, setBusy] = useState<TerminalSudo | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const linux = /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)
  const levels = TERMINAL_SUDO_LEVELS.filter((level) => linux || !runsThroughHelper(level))

  const choose = async (level: TerminalSudo, secret?: string) => {
    setBusy(level)
    setNote(runsThroughHelper(level) ? 'Waiting for your Linux password…' : null)
    try {
      const next = await api().invoke('terminal:sudo-set', level, secret)
      onChange(next)
      setNote(next.reason ?? null)
      if (next.level === level) {
        setAsking(false)
        setPassword('')
        setAgain('')
      }
    } catch (error) {
      setNote(error instanceof Error ? error.message.replace(/^.*Error: /, '') : 'That didn’t change.')
    } finally {
      setBusy(null)
    }
  }

  const mismatch = again.length > 0 && password !== again
  // The levels that wait for Remember admin rights say so once, under the last of them.
  const waiting: TerminalSudo[] = state.adminRights ? [] : levels.filter(runsThroughHelper)
  return (
    <div className="flex flex-col gap-1">
      {/* Picking one can ask for the administrator's password, so the arrow keys only move. */}
      <RadioGroup label="How sudo works in scTerminal" pickOnMove={false} className="flex flex-col gap-0.5">
        {levels.map((level) => {
          const { label, hint, risk } = TERMINAL_SUDO_TEXT[level]
          const needsRights = waiting.includes(level)
          const checked = state.level === level
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={checked}
              // Not `disabled` while it waits for an answer, which would take the keyboard off the one just picked.
              disabled={needsRights}
              aria-disabled={busy !== null || undefined}
              onClick={() => {
                if (busy !== null) return
                if (level === 'password') return setAsking(true)
                if (!checked) void choose(level)
              }}
              className={cx('flex items-start gap-3 rounded-md px-3 text-left transition-colors disabled:opacity-60 aria-disabled:opacity-60', compact ? 'py-1 text-sm' : 'py-2.5', checked ? 'bg-accent-soft' : 'enabled:hover:bg-hover')}
            >
              <span aria-hidden className={cx('mt-0.5 grid size-5 shrink-0 place-items-center rounded-xs', checked ? 'bg-accent text-on-accent' : 'border-2 border-outline bg-raised')}>
                {checked && <Icon name="tick" size={14} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block">{label}</span>
                {!compact && <span className="block text-sm text-ink-2">{hint}</span>}
                {risk && (checked || !compact) && <span className="block text-sm text-danger">{risk}</span>}
                {level === waiting.at(-1) && <span className="mt-1 block text-sm text-ink-2">{waiting.length > 1 ? 'These need' : 'Needs'} Remember admin rights, in Settings › About.</span>}
              </span>
            </button>
          )
        })}
      </RadioGroup>
      {asking && (
        <form
          className="flex flex-col gap-3 px-3 py-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (password && !mismatch) void choose('password', password)
          }}
        >
          <p className="text-sm text-ink-2">A password for scTerminal’s sudo, apart from your Linux one. It’s kept by root, hashed, and asked for in the terminal.</p>
          <Input type="password" autoFocus aria-label="scTerminal password" placeholder="scTerminal password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value.replace(/[\r\n]/g, ''))} maxLength={200} />
          <Input type="password" aria-label="The same password again" placeholder="The same again" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value.replace(/[\r\n]/g, ''))} maxLength={200} />
          {mismatch && <p className="sc-error mt-0">These aren’t the same.</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!password || password !== again || busy !== null}>
              Set password
            </Button>
          </div>
        </form>
      )}
      {note && (
        <p role="status" className="px-3 text-sm text-ink-2">
          {note}
        </p>
      )}
    </div>
  )
}
