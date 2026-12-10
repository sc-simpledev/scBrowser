import { useEffect, useState } from 'react'
import { Button, cx, Input } from '@scbrowser/ui'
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
  return (
    <div className="flex flex-col gap-1">
      <div role="radiogroup" aria-label="How sudo works in scTerminal" className="flex flex-col gap-0.5">
        {levels.map((level) => {
          const { label, hint, risk } = TERMINAL_SUDO_TEXT[level]
          const needsRights = runsThroughHelper(level) && !state.adminRights
          const checked = state.level === level
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={checked}
              disabled={busy !== null || needsRights}
              onClick={() => {
                if (level === 'password') return setAsking(true)
                if (!checked) void choose(level)
              }}
              className={cx('flex items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors enabled:hover:bg-surface-hover disabled:opacity-60', checked && 'bg-surface-active')}
            >
              <span aria-hidden className={cx('mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full border', checked ? 'border-accent' : 'border-border-strong')}>
                {checked && <span className="size-1.5 rounded-full bg-accent" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm">{label}</span>
                {!compact && <span className="block text-xs text-text-faint">{hint}</span>}
                {risk && (checked || !compact) && <span className="block text-xs text-danger">{risk}</span>}
                {needsRights && <span className="block text-xs text-text-faint">Needs Remember admin rights, in Settings › About.</span>}
              </span>
            </button>
          )
        })}
      </div>
      {asking && (
        <form
          className="flex flex-col gap-2 rounded-md border border-border p-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (password && !mismatch) void choose('password', password)
          }}
        >
          <p className="text-xs text-text-muted">A password for scTerminal’s sudo, apart from your Linux one. It’s kept by root, hashed, and asked for in the terminal.</p>
          <Input type="password" autoFocus aria-label="scTerminal password" placeholder="scTerminal password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value.replace(/[\r\n]/g, ''))} maxLength={200} />
          <Input type="password" aria-label="The same password again" placeholder="The same again" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value.replace(/[\r\n]/g, ''))} maxLength={200} />
          {mismatch && <p className="text-xs text-danger">These aren’t the same.</p>}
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
        <p role="status" className="px-2.5 text-xs text-text-muted">
          {note}
        </p>
      )}
    </div>
  )
}
