import { Copy, Eye, EyeOff, Pencil, RefreshCw, User, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Button, Checkbox, cx, IconButton, Input, Notice, Segmented, Switch, Tooltip } from '@scbrowser/ui'
import { EMPTY_IDENTITY, formatTotp, generatePassword, IDENTITY_FIELDS, identityName, MIN_MASTER_LENGTH, PASSWORD_LOCK_CHOICES, passwordStrength, STRENGTH_LABELS, type Identity, type LeakCheck, type PasswordEntry, type PasswordState, type PasswordSummary, type TotpCode } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { ConfirmButton } from '../ConfirmButton'
import { EmptyState, NoMatches } from '../EmptyState'
import { Field, FIELD_PAIR } from '../Field'
import { LIST, ROW, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { PageActions } from '../PageHeader'
import { Row, RowSelect } from '../settingsParts'
import { RowButtons } from '../RowButtons'
import { SiteTile } from '../SiteTile'
import { Choice, ChoiceList } from '../../shared/ChoiceList'

const cleanError = (error: Error) => error.message.replace(/^.*Error: /, '')
const random = (values: Uint32Array) => void crypto.getRandomValues(values as Uint32Array<ArrayBuffer>)
const strongPassword = (length = 20, options: { symbols?: boolean; digits?: boolean } = {}) => generatePassword(random, length, options)
const siteName = (origin: string) => origin.replace(/^https:\/\//, '')

/** What went wrong in a form, over its buttons. */
const Problem = ({ children }: { children: string }) => (
  <p role="alert" className="sc-error mt-0">
    {children}
  </p>
)

/** The first time here: with a master password, or sealed by this computer's keychain alone. */
function CreateVault({ reload }: { reload: () => void }) {
  const [useMaster, setUseMaster] = useState(true)
  const [master, setMaster] = useState('')
  const [again, setAgain] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (useMaster && master !== again) return setProblem("Those passwords don't match.")
    setBusy(true)
    void api()
      .invoke('passwords:create', useMaster ? master : '')
      .then(reload)
      .catch((error: Error) => setProblem(cleanError(error)))
      .finally(() => setBusy(false))
  }
  return (
    <form aria-label="Set up passwords" onSubmit={submit}>
      <Card title="Set up saved passwords" description="Choose how your logins are sealed on this computer. You can change this later." bodyClassName="flex flex-col gap-5">
        <ChoiceList label="How your logins are sealed">
          <Choice checked={useMaster} label="Use a master password" note="Asks for it to unlock. scTerra doesn't keep it, so if you forget it your logins can't be recovered." onSelect={() => setUseMaster(true)} />
          <Choice checked={!useMaster} label="No master password" note="Opens by itself, sealed by this computer's keychain, like Chrome. Anyone using your account can see them." onSelect={() => setUseMaster(false)} />
        </ChoiceList>
        {useMaster && <NewMaster label="Master password" master={master} onMaster={setMaster} again={again} onAgain={setAgain} />}
        {problem && <Problem>{problem}</Problem>}
        <Button type="submit" variant="primary" className="self-start" disabled={busy || (useMaster && !master)}>
          {busy ? 'Setting up…' : 'Create vault'}
        </Button>
      </Card>
    </form>
  )
}

/** A new master password, typed twice, and how strong it is. `label` is the first box's accessible name. */
function NewMaster({ label, master, onMaster, again, onAgain }: { label: string; master: string; onMaster: (text: string) => void; again: string; onAgain: (text: string) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className={FIELD_PAIR}>
        <Field label="Master password">
          <Input type="password" autoFocus aria-label={label} placeholder={`At least ${MIN_MASTER_LENGTH} characters`} value={master} onChange={(e) => onMaster(e.target.value)} />
        </Field>
        <Field label="The same again">
          <Input type="password" aria-label="Repeat master password" placeholder="Repeat it" value={again} onChange={(e) => onAgain(e.target.value)} />
        </Field>
      </div>
      {master && <StrengthMeter password={master} />}
    </div>
  )
}

/** Four steps and a word, coloured from danger to success. */
function StrengthMeter({ password }: { password: string }) {
  const score = passwordStrength(password)
  const colour = score < 2 ? 'bg-danger' : score < 3 ? 'bg-accent' : 'bg-success'
  return (
    <div role="img" className="flex items-center gap-3" aria-label={`Strength: ${STRENGTH_LABELS[score]}`}>
      <div className="flex flex-1 gap-1">
        {[1, 2, 3, 4].map((bar) => (
          <span key={bar} className={cx('h-2 flex-1 rounded-xs', bar <= Math.max(1, score) ? colour : 'bg-track')} />
        ))}
      </div>
      <span className="min-w-16 text-right text-sm text-ink-2">{STRENGTH_LABELS[score]}</span>
    </div>
  )
}

function UnlockVault({ reload }: { reload: () => void }) {
  const [master, setMaster] = useState('')
  const [wrong, setWrong] = useState(false)
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setWrong(false)
    void api()
      .invoke('passwords:unlock', master)
      .then((opened) => {
        if (opened) reload()
        else setWrong(true)
      })
      .finally(() => setBusy(false))
  }
  return (
    <form aria-label="Unlock passwords" onSubmit={submit}>
      <Card title="Unlock your passwords" bodyClassName="flex flex-col gap-4">
        <Field label="Master password">
          <Input type="password" autoFocus aria-label="Master password" aria-invalid={wrong} value={master} onChange={(e) => setMaster(e.target.value)} />
        </Field>
        {wrong && <Problem>That isn't the master password.</Problem>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" disabled={busy || !master}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </Button>
          <Button variant="ghost" aria-expanded={forgot} onClick={() => setForgot(!forgot)}>
            Forgot it?
          </Button>
        </div>
        {forgot && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="max-w-[60ch] text-ink-2">Nobody can recover it. You can only start again, which deletes every saved login.</p>
            <Button variant="danger" className="-ml-5" onClick={() => void api().invoke('passwords:reset').then(reload)}>
              Delete all and start again
            </Button>
          </div>
        )}
      </Card>
    </form>
  )
}

/** The setup key field. A saved key is never shown again, only replaced or removed. */
function TotpField({ saved, onChange }: { saved: boolean; onChange: (totp: string | undefined) => void }) {
  const [mode, setMode] = useState<'saved' | 'replace' | 'remove'>(saved ? 'saved' : 'replace')
  const [draft, setDraft] = useState('')
  if (mode === 'saved' || mode === 'remove') {
    return (
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
        <span>{mode === 'saved' ? 'Two-step codes are set up' : 'Two-step codes will be removed when you save'}</span>
        {mode === 'saved' ? (
          <span className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setMode('replace')}>
              Replace key
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setMode('remove')
                onChange('')
              }}
            >
              Remove
            </Button>
          </span>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setMode('saved')
              onChange(undefined)
            }}
          >
            Keep them
          </Button>
        )}
      </div>
    )
  }
  return (
    <Field label={saved ? 'New two-step key' : 'Two-step key (optional)'} hint={!saved && !draft && 'When a site turns on two-step sign-in, it shows a key beside its QR code. Paste it here and scTerra makes the codes.'}>
      <Input
        aria-label="Two-step key"
        placeholder="The key, or an otpauth:// address"
        autoComplete="off"
        spellCheck={false}
        className="font-mono"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          // Left empty while replacing keeps the old key, rather than quietly removing it.
          onChange(e.target.value.trim() ? e.target.value : saved ? undefined : '')
        }}
      />
    </Field>
  )
}

/** A two-step code with a thin bar running down to the next one. Clicking copies it. */
function TotpChip({ id }: { id: string }) {
  const [code, setCode] = useState<TotpCode | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let live = true
    const load = () =>
      void api()
        .invoke('passwords:totp', id)
        .then((next) => {
          if (!live) return
          setCode(next)
          // A moment past the change, so the clock has moved on when it asks.
          timer = setTimeout(load, next.remaining * 1000 + 150)
        })
        .catch(() => live && setCode(null))
    load()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id])
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  if (!code) return null
  const left = code.period - (Math.floor(Date.now() / 1000) % code.period)
  return (
    <button
      type="button"
      aria-label={copied ? 'Two-step code copied' : `Copy two-step code, ${left} seconds left`}
      title={copied ? 'Copied. Cleared in 30 seconds' : 'Copy two-step code'}
      onClick={() =>
        void api().invoke('passwords:copy-totp', id).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        })
      }
      className="relative flex h-8 shrink-0 items-center overflow-hidden rounded-sm bg-soft px-2.5 font-mono text-sm text-on-accent-soft tabular-nums hover:bg-soft-hover"
    >
      {copied ? 'Copied' : formatTotp(code.code)}
      <span aria-hidden className={cx('absolute bottom-0 left-0 h-0.5', left <= 5 ? 'bg-danger' : 'bg-accent')} style={{ width: `${(left / code.period) * 100}%` }} />
    </button>
  )
}

function EntryForm({ initial, hasTotp = false, onDone }: { initial: PasswordEntry; hasTotp?: boolean; onDone: (saved: boolean) => void }) {
  const [entry, setEntry] = useState(initial)
  const [show, setShow] = useState(!initial.id)
  const [problem, setProblem] = useState<string | null>(null)
  const [generator, setGenerator] = useState(false)
  const [length, setLength] = useState(20)
  const [symbols, setSymbols] = useState(true)
  const [digits, setDigits] = useState(true)
  const set = (patch: Partial<PasswordEntry>) => setEntry({ ...entry, ...patch })
  const regenerate = (next: { length?: number; symbols?: boolean; digits?: boolean } = {}) => {
    set({ password: strongPassword(next.length ?? length, { symbols: next.symbols ?? symbols, digits: next.digits ?? digits }) })
    setShow(true)
  }
  return (
    <form
      aria-label={initial.id ? 'Edit login' : 'New login'}
      className="sc-panel flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void api()
          .invoke('passwords:save', entry)
          .then(() => onDone(true))
          .catch((error: Error) => setProblem(cleanError(error)))
      }}
    >
      <h2 className="text-lg leading-[1.3]">{initial.id ? 'Edit login' : 'New login'}</h2>
      <div className={FIELD_PAIR}>
        <Field label="Website">
          <Input autoFocus aria-label="Website" placeholder="https://example.com" value={entry.url} onChange={(e) => set({ url: e.target.value })} />
        </Field>
        <Field label="Username">
          <Input aria-label="Username" placeholder="Username or email" autoComplete="off" value={entry.username} onChange={(e) => set({ username: e.target.value })} />
        </Field>
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex items-end gap-1">
          <Field label="Password" className="flex-1">
            <Input type={show ? 'text' : 'password'} aria-label="Password" autoComplete="off" spellCheck={false} className="font-mono" value={entry.password} onChange={(e) => set({ password: e.target.value })} />
          </Field>
          <IconButton label={show ? 'Hide password' : 'Show password'} className="mb-1 ml-1" onClick={() => setShow(!show)}>
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </IconButton>
          <IconButton
            label="Make a strong password"
            className="mb-1"
            onClick={() => {
              regenerate()
              setGenerator(true)
            }}
          >
            <RefreshCw size={18} />
          </IconButton>
        </div>
        {entry.password && <StrengthMeter password={entry.password} />}
        {generator && (
          <div role="group" aria-label="Password generator" className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
            <label className="flex items-center gap-3 tabular-nums">
              Length {length}
              <input
                type="range"
                min={8}
                max={64}
                value={length}
                aria-label="Password length"
                className="w-36 accent-(--sc-accent)"
                onChange={(e) => {
                  setLength(Number(e.target.value))
                  regenerate({ length: Number(e.target.value) })
                }}
              />
            </label>
            <Checkbox
              checked={digits}
              onChange={(on) => {
                setDigits(on)
                regenerate({ digits: on })
              }}
            >
              Numbers
            </Checkbox>
            <Checkbox
              checked={symbols}
              onChange={(on) => {
                setSymbols(on)
                regenerate({ symbols: on })
              }}
            >
              Symbols
            </Checkbox>
          </div>
        )}
      </div>
      <Field label="Note (optional)">
        <Input aria-label="Note" value={entry.note} onChange={(e) => set({ note: e.target.value })} />
      </Field>
      <TotpField
        saved={hasTotp}
        onChange={(totp) => {
          const { totp: _old, ...rest } = entry
          setEntry(totp === undefined ? rest : { ...rest, totp })
        }}
      />
      {problem && <Problem>{problem}</Problem>}
      <div className="flex gap-2">
        {/* Changing a login leaves Add login at the top as the page's main button. */}
        <Button type="submit" variant={initial.id ? 'secondary' : 'primary'}>
          Save
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function LoginRow({ login, reload }: { login: PasswordSummary; reload: () => void }) {
  const [shown, setShown] = useState<string | null>(null)
  const [editing, setEditing] = useState<PasswordEntry | null>(null)
  const [copied, setCopied] = useState(false)
  if (editing) {
    return (
      <li className="py-2">
        <EntryForm
          initial={editing}
          hasTotp={!!login.totp}
          onDone={(saved) => {
            setEditing(null)
            setShown(null)
            if (saved) reload()
          }}
        />
      </li>
    )
  }
  const flags = [login.weak && 'weak', login.reused && 'reused', login.leaked && 'leaked'].filter((flag) => flag !== false)
  return (
    <li className={ROW}>
      <SiteTile name={siteName(login.origin)} />
      <div className={ROW_TEXT}>
        <span className={ROW_TITLE}>{siteName(login.origin)}</span>
        <span className="flex min-w-0 flex-wrap gap-x-3 text-sm">
          <span className={ROW_META}>
            {login.username || 'No username'}
            {login.note && ` · ${login.note}`}
          </span>
          {flags.length > 0 && <span className="text-danger first-letter:uppercase">{flags.join(', ')}</span>}
          {flags.length > 0 && /^https?:/.test(login.origin) && (
            // On its own line in a narrow window, and over the row's buttons, which lie across the words there.
            <span className="relative z-1 max-[720px]:basis-full">
              {/* Most sites answer this standard address with their own change-password page. */}
              <button type="button" className="sc-link" onClick={() => void api().invoke('browser:open', `${new URL(login.origin).origin}/.well-known/change-password`)}>
                Change password
              </button>
            </span>
          )}
        </span>
      </div>
      <RowButtons
        kept={
          <>
            {login.totp && <TotpChip id={login.id} />}
            <span className="flex items-center gap-1">
              <span className={cx('font-mono text-sm select-text', shown === null ? 'text-ink-2' : 'max-w-64 [overflow-wrap:anywhere] max-[720px]:max-w-32')}>{shown ?? '••••••••'}</span>
              <IconButton
                size="sm"
                label={shown === null ? 'Show password' : 'Hide password'}
                onClick={() => (shown === null ? void api().invoke('passwords:reveal', login.id).then(setShown) : setShown(null))}
              >
                {shown === null ? <Eye size={16} /> : <EyeOff size={16} />}
              </IconButton>
            </span>
          </>
        }
      >
        {login.username && (
          <IconButton size="sm" label="Copy username" onClick={() => void navigator.clipboard.writeText(login.username)}>
            <User size={16} />
          </IconButton>
        )}
        <IconButton
          size="sm"
          label={copied ? 'Copied. Cleared in 30 seconds' : 'Copy password'}
          onClick={() =>
            void api().invoke('passwords:copy', login.id).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            })
          }
        >
          <Copy size={16} />
        </IconButton>
        <IconButton
          size="sm"
          label="Edit login"
          onClick={() =>
            void api().invoke('passwords:reveal', login.id).then((password) => {
              setEditing({ id: login.id, url: login.origin, username: login.username, password, note: login.note })
            })
          }
        >
          <Pencil size={16} />
        </IconButton>
        {/* A saved password can't be got back, so the first press asks. */}
        <Tooltip label="Delete login">
          <ConfirmButton size="sm" variant="ghost" confirmLabel="Delete?" onConfirm={() => void api().invoke('passwords:remove', login.id).then(reload)} className="h-7 min-w-7 rounded-sm px-0 data-asking:px-2">
            <X aria-hidden size={16} className="text-ink-nav" />
            <span className="sr-only">Delete login</span>
          </ConfirmButton>
        </Tooltip>
      </RowButtons>
    </li>
  )
}

const formatDay = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Only runs when asked, and sends no password: just the first 5 characters of each one's SHA-1. */
function LeakCheckCard({ count, onChecked }: { count: number; onChecked: () => void }) {
  const [status, setStatus] = useState<LeakCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => void api().invoke('passwords:leak-status').then(setStatus).catch(() => undefined), [count])
  const run = () => {
    setBusy(true)
    setProblem(null)
    void api()
      .invoke('passwords:check-leaks')
      .then((next) => {
        setStatus(next)
        onChecked()
      })
      .catch((error: Error) => setProblem(cleanError(error)))
      .finally(() => setBusy(false))
  }
  if (count === 0) return null
  return (
    <Card
      plain
      title="Leak check"
      description="Looks your passwords up in Have I Been Pwned's list of breached passwords. Your passwords never leave this computer: only the first 5 characters of a scrambled copy of each are sent, and the match is made here."
      actions={
        <Button size="sm" disabled={busy} onClick={run}>
          {busy ? 'Checking…' : status?.checkedAt ? 'Check again' : 'Check now'}
        </Button>
      }
    >
      {status?.checkedAt && !busy && (
        <p role="status" className="flex flex-wrap gap-x-3">
          <span className={cx(status.leaked > 0 && 'text-danger')}>
            {status.leaked > 0
              ? `${status.leaked} ${status.leaked === 1 ? 'password has' : 'passwords have'} turned up in a breach. Change ${status.leaked === 1 ? 'it' : 'them'} on those sites.`
              : 'None of your passwords turned up in a breach.'}
          </span>
          <span className="text-ink-2">Checked {formatDay(status.checkedAt)}</span>
        </p>
      )}
      {problem && <Problem>{problem}</Problem>}
    </Card>
  )
}

function ChangeMaster({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <form
      aria-label="Change master password"
      className="flex flex-col items-start gap-4 pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        void api()
          .invoke('passwords:change-master', current, next)
          .then((changed) => (changed ? onDone() : setProblem("That isn't your current master password.")))
          .catch((error: Error) => setProblem(cleanError(error)))
      }}
    >
      <div className={cx(FIELD_PAIR, 'w-full')}>
        <Field label="Current master password">
          <Input type="password" autoFocus aria-label="Current master password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New master password">
          <Input type="password" aria-label="New master password" placeholder={`At least ${MIN_MASTER_LENGTH} characters`} value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
      </div>
      {problem && <Problem>{problem}</Problem>}
      <Button type="submit" disabled={!current || !next}>
        Change it
      </Button>
    </form>
  )
}

/** Addresses and contact details, offered from the key button and the menu in text fields. */
function Details() {
  const [identities, setIdentities] = useState<Identity[]>([])
  const [editing, setEditing] = useState<Identity | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(() => void api().invoke('autofill:list').then(setIdentities), [])
  useEffect(load, [load])
  return (
    <Card
      plain
      title="Addresses and details"
      description="Filled into forms from the key button and the menu in text fields."
      flush
      actions={
        <Button size="sm" onClick={() => setEditing({ ...EMPTY_IDENTITY })}>
          Add
        </Button>
      }
    >
      {editing && (
        <form
          aria-label={editing.id ? 'Edit details' : 'New details'}
          className="flex flex-col gap-4 py-3"
          onSubmit={(e) => {
            e.preventDefault()
            void api()
              .invoke('autofill:save', editing)
              .then(() => {
                setEditing(null)
                setProblem(null)
                load()
              })
              .catch((error: Error) => setProblem(cleanError(error)))
          }}
        >
          <div className={FIELD_PAIR}>
            {IDENTITY_FIELDS.map(({ key, label }) => (
              <Field key={key} label={label}>
                <Input aria-label={label} autoComplete="off" value={editing[key]} onChange={(e) => setEditing({ ...editing, [key]: e.target.value })} />
              </Field>
            ))}
          </div>
          {problem && <Problem>{problem}</Problem>}
          <div className="flex gap-2">
            <Button type="submit">Save</Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {identities.length === 0 && !editing && <EmptyState>Nothing yet: add your name and address to fill in forms from the key button.</EmptyState>}
      {identities.length > 0 && (
        <ul className={cx(LIST, '-mx-2')}>
          {identities.map((identity) => (
            <li key={identity.id} className={ROW}>
              <span className={ROW_TEXT}>
                <span className={ROW_TITLE}>{identityName(identity)}</span>
                <span className={ROW_META}>{[identity.address1, identity.city, identity.email].filter(Boolean).join(', ')}</span>
              </span>
              <RowButtons>
                <IconButton size="sm" label="Edit details" onClick={() => setEditing(identity)}>
                  <Pencil size={16} />
                </IconButton>
                <IconButton size="sm" label="Delete details" onClick={() => void api().invoke('autofill:remove', identity.id!).then(load)}>
                  <X size={16} />
                </IconButton>
              </RowButtons>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Adds a master password to a vault that opens by itself. */
function AddMaster({ onDone }: { onDone: () => void }) {
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <form
      aria-label="Add a master password"
      className="flex flex-col items-start gap-4 pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (next !== again) return setProblem("Those passwords don't match.")
        void api()
          .invoke('passwords:set-master', next)
          .then(onDone)
          .catch((error: Error) => setProblem(cleanError(error)))
      }}
    >
      <div className="w-full">
        <NewMaster label="New master password" master={next} onMaster={setNext} again={again} onAgain={setAgain} />
      </div>
      {problem && <Problem>{problem}</Problem>}
      <Button type="submit" disabled={!next}>
        Add it
      </Button>
    </form>
  )
}

/** Goes back to the keychain alone, after checking the current password. */
function RemoveMaster({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <form
      aria-label="Remove master password"
      className="flex flex-col items-start gap-4 pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        void api()
          .invoke('passwords:remove-master', current)
          .then((removed) => (removed ? onDone() : setProblem("That isn't your current master password.")))
          .catch((error: Error) => setProblem(cleanError(error)))
      }}
    >
      <p className="max-w-[68ch] text-ink-2">Your logins will open by themselves, sealed by this computer's keychain. Anyone using your account will be able to see them.</p>
      <Field label="Current master password" className="w-full">
        <Input type="password" autoFocus aria-label="Current master password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </Field>
      {problem && <Problem>{problem}</Problem>}
      <Button type="submit" variant="danger" className="-ml-5" disabled={!current}>
        Remove it
      </Button>
    </form>
  )
}

function Options({ reload, master }: { reload: () => void; master: boolean }) {
  const [minutes, setMinutes] = useState<number | null>(null)
  const [offer, setOffer] = useState(true)
  const [offerLocked, setOfferLocked] = useState(true)
  const [suggestOn, setSuggestOn] = useState(true)
  const [autoFill, setAutoFill] = useState(true)
  const [note, setNote] = useState<string | null>(null)
  const [changing, setChanging] = useState<'change' | 'add' | 'remove' | null>(null)
  const [exporting, setExporting] = useState(false)
  useEffect(() => {
    void api().invoke('settings:get').then(({ passwordLockMinutes, passwordOfferSave, passwordOfferLocked, passwordSuggest, passwordAutoFill }) => {
      setSuggestOn(passwordSuggest)
      setAutoFill(passwordAutoFill)
      setMinutes(passwordLockMinutes)
      setOffer(passwordOfferSave)
      setOfferLocked(passwordOfferLocked)
    })
  }, [])
  if (minutes === null) return null
  return (
    <Card plain title="Options" label="Password options" flush>
      {master && (
        <Row label="Lock after" hint="How long saved logins stay unlocked while you don’t use them.">
          <RowSelect
            aria-label="Lock after"
            value={minutes}
            onChange={(e) => {
              const passwordLockMinutes = Number(e.target.value)
              setMinutes(passwordLockMinutes)
              void api().invoke('settings:set', { passwordLockMinutes })
            }}
          >
            {PASSWORD_LOCK_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {choice === 0 ? 'Only when closed' : `${choice} minutes unused`}
              </option>
            ))}
          </RowSelect>
        </Row>
      )}
      <Row label="Show saved logins under sign-in fields" hint="Click a username or password field to pick a login, or to get a strong password on sign-up forms.">
        <Switch
          label="Show saved logins under sign-in fields"
          checked={suggestOn}
          onChange={(passwordSuggest) => {
            setSuggestOn(passwordSuggest)
            void api().invoke('settings:set', { passwordSuggest })
          }}
        />
      </Row>
      <Row label="Fill in automatically" hint="When a site has exactly one saved login, its sign-in form is filled as the page opens. Only on the exact site it was saved for, and never in frames.">
        <Switch
          label="Fill in automatically"
          checked={autoFill}
          onChange={(passwordAutoFill) => {
            setAutoFill(passwordAutoFill)
            void api().invoke('settings:set', { passwordAutoFill })
          }}
        />
      </Row>
      <Row label="Offer to save when you sign in">
        <Switch
          label="Offer to save when you sign in"
          checked={offer}
          onChange={(passwordOfferSave) => {
            setOffer(passwordOfferSave)
            void api().invoke('settings:set', { passwordOfferSave })
          }}
        />
      </Row>
      {master && (
        <Row label="Also offer while locked" hint="It can't check what's saved until you unlock, so it may ask about logins you already have. The login stays in memory for a minute at most.">
          <Switch
            label="Also offer while locked"
            checked={offerLocked}
            disabled={!offer}
            onChange={(passwordOfferLocked) => {
              setOfferLocked(passwordOfferLocked)
              void api().invoke('settings:set', { passwordOfferLocked })
            }}
          />
        </Row>
      )}
      <div className="flex flex-col gap-3 pt-3">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              setNote(null)
              void api()
                .invoke('passwords:import')
                .then((count) => {
                  if (count === null) return
                  setNote(`Imported ${count} ${count === 1 ? 'login' : 'logins'}.`)
                  reload()
                })
                .catch((error: Error) => setNote(cleanError(error)))
            }}
          >
            Import from CSV
          </Button>
          <Button size="sm" aria-expanded={exporting} onClick={() => setExporting(!exporting)}>
            Export to CSV
          </Button>
          {master ? (
            <>
              <Button size="sm" aria-expanded={changing === 'change'} onClick={() => setChanging(changing === 'change' ? null : 'change')}>
                Change master password
              </Button>
              <Button size="sm" aria-expanded={changing === 'remove'} onClick={() => setChanging(changing === 'remove' ? null : 'remove')}>
                Remove master password
              </Button>
            </>
          ) : (
            <Button size="sm" aria-expanded={changing === 'add'} onClick={() => setChanging(changing === 'add' ? null : 'add')}>
              Add a master password
            </Button>
          )}
        </div>
        {exporting && (
          <Notice
            tone="problem"
            action={
              <Button
                size="sm"
                onClick={() => {
                  setExporting(false)
                  void api().invoke('passwords:export').then((saved) => saved && setNote('Exported. Delete the file when you’re done.'))
                }}
              >
                Export anyway
              </Button>
            }
          >
            The file holds every password in plain text, and anyone who opens it can read them. Delete it when you're done.
          </Notice>
        )}
        {changing === 'change' && <ChangeMaster onDone={() => { setChanging(null); setNote('Master password changed.') }} />}
        {changing === 'add' && <AddMaster onDone={() => { setChanging(null); setNote('Master password added.'); reload() }} />}
        {changing === 'remove' && <RemoveMaster onDone={() => { setChanging(null); setNote('Master password removed.'); reload() }} />}
        {note && <p role="status">{note}</p>}
      </div>
    </Card>
  )
}

type Health = 'all' | 'weak' | 'reused' | 'leaked'

export function PasswordsPage() {
  const [state, setState] = useState<PasswordState | null>(null)
  const [logins, setLogins] = useState<PasswordSummary[]>([])
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const [health, setHealth] = useState<Health>('all')

  const reload = useCallback(() => {
    void api().invoke('passwords:state').then((next) => {
      setState(next)
      if (next.unlocked) void api().invoke('passwords:list').then(setLogins)
      else setLogins([])
    })
  }, [])
  useEffect(reload, [reload])
  // It can lock itself while this page is open, or be unlocked from the toolbar: the list is read
  // again either way, or a vault opened elsewhere would show as empty here.
  const unlocked = state?.unlocked
  useEffect(() => {
    const timer = setInterval(() => void api().invoke('passwords:state').then((next) => next.unlocked !== unlocked && reload()), 5000)
    return () => clearInterval(timer)
  }, [unlocked, reload])

  const shown = useMemo(() => {
    const needle = filter.toLowerCase()
    return logins.filter((login) => `${login.origin} ${login.username} ${login.note}`.toLowerCase().includes(needle) && (health === 'all' || login[health]))
  }, [logins, filter, health])
  const weakCount = logins.filter((login) => login.weak).length
  const reusedCount = logins.filter((login) => login.reused).length
  const leakedCount = logins.filter((login) => login.leaked).length

  if (!state) return null
  if (!state.available) return <EmptyState>Private windows don't use saved passwords.</EmptyState>
  if (!state.exists) return <CreateVault reload={reload} />
  if (!state.unlocked) return <UnlockVault reload={reload} />

  const flagged = weakCount + reusedCount + leakedCount > 0
  const filters: [Health, string][] = [
    ['all', `All ${logins.length}`],
    ['weak', `Weak ${weakCount}`],
    ['reused', `Reused ${reusedCount}`]
  ]
  if (leakedCount > 0 || health === 'leaked') filters.push(['leaked', `Leaked ${leakedCount}`])
  const add = !adding && (
    <Button variant="primary" onClick={() => setAdding(true)}>
      Add login
    </Button>
  )

  return (
    <>
      <PageActions>
        {state.master && <Button onClick={() => void api().invoke('passwords:lock').then(reload)}>Lock</Button>}
        {/* With nothing saved yet, the button is under the words that say so. */}
        {logins.length > 0 && add}
      </PageActions>
      <section aria-label="Logins" className="flex flex-col gap-4">
        {adding && (
          <EntryForm
            initial={{ url: '', username: '', password: strongPassword(), note: '' }}
            onDone={(saved) => {
              setAdding(false)
              if (saved) reload()
            }}
          />
        )}
        {logins.length > 0 && (
          <>
            <Input aria-label="Find a login" placeholder="Find a login" value={filter} onChange={(e) => setFilter(e.target.value)} />
            {flagged || health !== 'all' ? (
              <div className="max-w-full">
                <Segmented label="Password health" size="sm" fill={false} value={health} options={filters} onChange={setHealth} />
              </div>
            ) : (
              <p className="text-sm text-ink-2">No weak or reused passwords.</p>
            )}
          </>
        )}
        {logins.length === 0 && !adding && <EmptyState action={add}>No logins yet: sign in to a site and scTerra will offer to save it, or add one here.</EmptyState>}
        {logins.length > 0 && shown.length === 0 && <NoMatches>{filter.trim() ? undefined : `No ${health} passwords.`}</NoMatches>}
        {shown.length > 0 && (
          <ul className={LIST}>
            {shown.map((login) => (
              <LoginRow key={login.id} login={login} reload={reload} />
            ))}
          </ul>
        )}
      </section>
      <div className="flex flex-col gap-10 pt-4">
        <LeakCheckCard count={logins.length} onChecked={reload} />
        <Details />
        <Options reload={reload} master={state.master} />
        <p className="max-w-[68ch] text-sm text-ink-2">
          Logins and details are sealed with {state.master ? 'your master password' : "this computer's keychain"}, stay on this computer, and aren't synced. To fill them in, use the key button in the toolbar or <kbd className="sc-kbd">Ctrl</kbd> <kbd className="sc-kbd">Shift</kbd> <kbd className="sc-kbd">L</kbd>.
        </p>
      </div>
    </>
  )
}
