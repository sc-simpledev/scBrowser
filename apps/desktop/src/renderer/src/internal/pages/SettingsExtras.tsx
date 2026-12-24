import { Plus, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Button, Checkbox, cx, Input, Keys, Select } from '@scbrowser/ui'
import {
  CLEAR_KINDS,
  CLEAR_RANGES,
  comboFromKey,
  comboLabel,
  ASSISTANT_SHORTCUTS,
  FIXED_SHORTCUTS,
  GESTURE_ACTIONS,
  gestureArrows,
  isFixedCombo,
  isUsableCombo,
  isWebAddress,
  MAX_KEYS_PER_SHORTCUT,
  MAX_STARTUP_PAGES,
  SHORTCUT_GROUPS,
  SHORTCUTS,
  shortcutKeys,
  shortcutUsing,
  type ClearKind,
  type ClearRange,
  type Settings,
  type ShortcutId
} from '@scbrowser/shared'
import { api } from '../api'
import { Row, Searchable, Section } from '../settingsParts'
import { isComposing } from '../../shared/composing'

type Update = (patch: Partial<Settings>) => void

export const platform = () => (navigator.userAgent.includes('Mac OS') ? 'darwin' : 'other')

/** A web address from what was typed: `example.com` gets https:// in front, and `localhost:3000`, whose name isn't a scheme, http://. */
export function typedAddress(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const address = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed) ? trimmed : `${/^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed) ? 'http' : 'https'}://${trimmed}`
  return isWebAddress(address) ? address : null
}

/** Clear browsing data: a time and what to clear, then one button. */
export function ClearDataPanel() {
  const [range, setRange] = useState<ClearRange>('hour')
  const [kinds, setKinds] = useState<ClearKind[]>(['history', 'cache'])
  const [state, setState] = useState<'idle' | 'clearing' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)
  const clear = () => {
    setState('clearing')
    setError(null)
    api()
      .invoke('data:clear', range, kinds)
      .then(() => setState('done'))
      .catch((reason: unknown) => {
        setState('idle')
        setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Couldn’t clear that.')
      })
  }
  return (
    <>
      <Row label="Time range" keywords="clear delete erase history cookies cache">
        <Select
          aria-label="Time range"
          className="w-64 max-w-full"
          value={range}
          onChange={(e) => {
            setRange(e.target.value as ClearRange)
            setState('idle')
          }}
        >
          {CLEAR_RANGES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </Select>
      </Row>
      <Searchable text="clear delete history downloads cookies site data cache">
        <fieldset className="flex flex-col gap-4 py-3">
          <legend className="sr-only">What to clear</legend>
          {CLEAR_KINDS.map((kind) => (
            <Checkbox
              key={kind.id}
              checked={kinds.includes(kind.id)}
              hint={kind.hint}
              onChange={(on) => {
                setKinds((current) => (on ? [...current, kind.id] : current.filter((other) => other !== kind.id)))
                setState('idle')
              }}
            >
              {kind.label}
            </Checkbox>
          ))}
        </fieldset>
      </Searchable>
      <Searchable text="clear data now">
        <div className="flex flex-wrap items-center gap-4 pt-3">
          <Button variant="primary" disabled={kinds.length === 0 || state === 'clearing'} onClick={clear}>
            {state === 'clearing' ? 'Clearing…' : 'Clear data'}
          </Button>
          {error && (
            <span role="alert" className="text-sm text-danger">
              {error}
            </span>
          )}
          {state === 'done' && (
            <span role="status" className="text-ink-2">
              Cleared.
            </span>
          )}
        </div>
      </Searchable>
    </>
  )
}

/** Addresses opened at start, in order, with a box to add one. */
export function StartupPages({ settings, update }: { settings: Settings; update: Update }) {
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const pages = settings.startupPages
  const add = (address: string | null) => {
    if (!address) return setProblem('That isn’t a web address.')
    if (pages.includes(address)) return setProblem('That page is already in the list.')
    update({ startupPages: [...pages, address].slice(0, MAX_STARTUP_PAGES) })
    setDraft('')
    setProblem(null)
  }
  return (
    <div className="flex flex-col gap-3 py-2">
      {pages.length === 0 && <p className="text-sm text-ink-2">No pages yet. Until you add one, a new tab opens.</p>}
      {pages.length > 0 && (
        <ul className="flex flex-col">
          {pages.map((page) => (
            <li key={page} className="flex min-h-11 items-center gap-2">
              <span className="min-w-0 flex-1 truncate" title={page}>
                {page.replace(/^https?:\/\//, '')}
              </span>
              <button type="button" aria-label={`Remove ${page}`} className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav hover:bg-hover" onClick={() => update({ startupPages: pages.filter((other) => other !== page) })}>
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          add(typedAddress(draft))
        }}
      >
        <Input aria-label="Page to open at start" placeholder="example.com" className="min-w-0 flex-1 basis-48" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" disabled={!draft.trim() || pages.length >= MAX_STARTUP_PAGES}>
          <Plus size={16} /> Add
        </Button>
        <Button type="button" variant="ghost" onClick={() => void api().invoke('startup:open-tabs').then((addresses) => addresses.length > 0 && update({ startupPages: [...new Set([...pages, ...addresses])].slice(0, MAX_STARTUP_PAGES) }))}>
          Use open tabs
        </Button>
      </form>
      {problem && (
        <p role="alert" className="sc-error mt-0">
          {problem}
        </p>
      )}
    </div>
  )
}

/** Home: the new tab page, or an address. */
export function HomePageRow({ settings, update }: { settings: Settings; update: Update }) {
  const [draft, setDraft] = useState(settings.homePage)
  const [problem, setProblem] = useState(false)
  useEffect(() => setDraft(settings.homePage), [settings.homePage])
  const save = () => {
    if (!draft.trim()) {
      setProblem(false)
      return update({ homePage: '' })
    }
    const address = typedAddress(draft)
    setProblem(!address)
    if (address) update({ homePage: address })
  }
  return (
    <Row setting="homePage" label="Home page" hint={problem ? 'That isn’t a web address.' : 'Where Home and Alt Home go. Leave it empty for the new tab page.'} tone={problem ? 'danger' : undefined} keywords="home button start">
      <Input
        aria-label="Home page"
        placeholder="New tab page"
        className="w-64! max-w-full"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isComposing(e)) save()
        }}
      />
    </Row>
  )
}

/** Sites in a list the person keeps, each with a button to take it out. */
export function SiteList({ sites, empty, onRemove, removeLabel = 'Remove' }: { sites: string[]; empty: string; onRemove: (site: string) => void; removeLabel?: string }) {
  if (sites.length === 0)
    return (
      <Searchable text={empty}>
        <p className="py-2 text-ink-2">{empty}</p>
      </Searchable>
    )
  return (
    <>
      {sites.map((site) => (
        <Row key={site} label={site}>
          <Button variant="ghost" onClick={() => onRemove(site)}>
            {removeLabel}
          </Button>
        </Row>
      ))}
    </>
  )
}

/** The gestures there are, as arrows. */
export function GestureList() {
  return (
    <Searchable text={`gestures ${GESTURE_ACTIONS.map((gesture) => gesture.label).join(' ')}`}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 py-2 min-[720px]:grid-cols-[auto_1fr_auto_1fr]">
        {GESTURE_ACTIONS.map((gesture) => (
          <Fragment key={gesture.id}>
            <dt className="font-mono text-ink-2" aria-label={gesture.path}>
              {gestureArrows(gesture.path)}
            </dt>
            <dd>{gesture.label}</dd>
          </Fragment>
        ))}
      </dl>
    </Searchable>
  )
}

/** One key, as a key cap. */
function KeyCap({ combo, onRemove }: { combo: string; onRemove?: () => void }) {
  const label = comboLabel(combo, platform())
  return (
    <span className={cx('inline-flex h-8 items-center gap-1 rounded-xs bg-press text-sm text-ink-nav', onRemove ? 'pr-1 pl-2.5' : 'px-2.5')}>
      <kbd className="font-sans">{label}</kbd>
      {onRemove && (
        <button type="button" aria-label={`Remove ${label}`} className="grid size-6 place-items-center rounded-xs hover:bg-hover" onClick={onRemove}>
          <X size={14} />
        </button>
      )}
    </span>
  )
}

/** A shortcut's keys, a button to add one by pressing it, and Reset once it's changed. */
function ShortcutRow({ id, label, settings, update, recording, setRecording }: { id: ShortcutId; label: string; settings: Settings; update: Update; recording: ShortcutId | null; setRecording: (id: ShortcutId | null) => void }) {
  const overrides = settings.shortcuts
  const keys = shortcutKeys(id, overrides)
  const changed = id in overrides
  const listening = recording === id
  const [note, setNote] = useState<string | null>(null)
  const box = useRef<HTMLButtonElement>(null)
  const setKeys = (next: string[], moved: Record<string, string[]> = {}) => update({ shortcuts: { ...overrides, ...moved, [id]: next } })

  useEffect(() => {
    if (!listening) return
    void api().invoke('shortcuts:recording', true)
    box.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) return setRecording(null)
      const combo = comboFromKey(event, platform())
      if (!combo) return
      if (!isUsableCombo(combo)) return setNote('Use Ctrl or Alt with a key, or a function key: other keys belong to the page.')
      if (isFixedCombo(combo)) return setNote(`${comboLabel(combo, platform())} picks a tab or workspace by its place, and can’t be changed.`)
      if (keys.includes(combo)) return setRecording(null)
      // A key another shortcut had leaves it, so each key does one thing.
      const other = shortcutUsing(combo, overrides, id)
      const moved = other ? { [other]: shortcutKeys(other, overrides).filter((key) => key !== combo) } : {}
      setKeys([...keys, combo].slice(-MAX_KEYS_PER_SHORTCUT), moved)
      setNote(other ? `Moved from ${SHORTCUTS.find((shortcut) => shortcut.id === other)!.label}.` : null)
      setRecording(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      void api().invoke('shortcuts:recording', false)
    }
  }, [listening])

  return (
    <Row label={label} hint={note ?? undefined} keywords={`shortcut key ${keys.map((key) => comboLabel(key, platform())).join(' ')}`}>
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {keys.length === 0 && !listening && <span className="text-ink-2">None</span>}
        {keys.map((key) => (
          <KeyCap key={key} combo={key} onRemove={() => setKeys(keys.filter((other) => other !== key))} />
        ))}
        <button
          ref={box}
          type="button"
          aria-label={listening ? `Press the keys for ${label}` : `Add a key for ${label}`}
          aria-pressed={listening}
          disabled={!listening && keys.length >= MAX_KEYS_PER_SHORTCUT}
          onClick={() => setRecording(listening ? null : id)}
          onBlur={() => listening && setRecording(null)}
          className={cx(
            'inline-flex h-8 items-center gap-1 rounded-sm px-2.5 text-sm font-semibold transition-[background-color,color,opacity] duration-(--sc-duration-fast) disabled:hidden',
            listening ? 'bg-accent text-on-accent' : 'text-accent-ink hover:bg-hover',
            // Quiet until the row is pointed at or reached with the keyboard, so the keys stand out.
            !listening && keys.length > 0 && 'opacity-0 focus-visible:opacity-100 [[data-setting]:focus-within_&]:opacity-100 [[data-setting]:hover_&]:opacity-100'
          )}
        >
          {listening ? (
            'Press keys…'
          ) : (
            <>
              <Plus size={14} /> Add
            </>
          )}
        </button>
        {changed && (
          <Button
            variant="ghost"
            aria-label={`Reset ${label}`} size="sm"
            onClick={() => {
              const { [id]: _gone, ...rest } = overrides
              update({ shortcuts: rest })
              setNote(null)
            }}
          >
            Reset
          </Button>
        )}
      </div>
    </Row>
  )
}

/** Every browser shortcut, by group, to change by pressing new keys. */
export function KeyboardPage({ settings, update }: { settings: Settings; update: Update }) {
  const [recording, setRecording] = useState<ShortcutId | null>(null)
  return (
    <>
      {SHORTCUT_GROUPS.map((group) => (
        <Section key={group} title={group} keywords="keyboard shortcuts keys hotkeys">
          {SHORTCUTS.filter((shortcut) => shortcut.group === group).map((shortcut) => (
            <ShortcutRow key={shortcut.id} id={shortcut.id} label={shortcut.label} settings={settings} update={update} recording={recording} setRecording={setRecording} />
          ))}
        </Section>
      ))}
      <Section title="In the assistant" description="In its box and its replies. These can’t be changed." keywords="keyboard shortcuts assistant chat">
        {ASSISTANT_SHORTCUTS.map((key) => (
          <Row key={key.label} label={key.label}>
            <Keys label={key.keys} />
          </Row>
        ))}
      </Section>
      <Section title="Fixed keys" description="These can’t be changed." keywords="keyboard shortcuts">
        {FIXED_SHORTCUTS.map((fixed) => (
          <Row key={fixed.label} label={fixed.label}>
            <Keys label={platform() === 'darwin' ? fixed.keys.replace(/\bCtrl\b/g, '⌘').replace(/\bAlt\b/g, '⌥') : fixed.keys} />
          </Row>
        ))}
        <Row label="Reset every shortcut" hint="Puts back the keys scTerra comes with.">
          <Button variant="ghost" disabled={Object.keys(settings.shortcuts).length === 0} onClick={() => update({ shortcuts: {} })}>
            Reset all
          </Button>
        </Row>
      </Section>
    </>
  )
}
