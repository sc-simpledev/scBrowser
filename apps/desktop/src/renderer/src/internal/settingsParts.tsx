import { RotateCcw } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Button, cx, Icon, IconButton, Select } from '@scbrowser/ui'
import { isChangedSetting, type Settings } from '@scbrowser/shared'
import { Card } from './Card'
import { ConfirmButton } from './ConfirmButton'
import { CARD_ROW, ROW_END } from './lists'

/** Fired when a search result's name is clicked: Settings leaves the search and shows it on its page. */
export const JUMP_TO_SETTING = 'sc-settings-jump'
export interface SettingJump {
  group: string
  label: string
  /** The row's own id, for one on another page. */
  id: string
}

/** The page a row is on, and how it tells the page which settings it holds (for "Reset this page"). */
const GroupScope = createContext<{ id: string; register: (key: keyof Settings, on: boolean) => void } | null>(null)

/**
 * Settings search: each row knows the words around it (its page, its section, its own label, hint
 * and keywords), and hides itself when they don't hold every word searched for. Sections and pages
 * with nothing left showing are hidden by CSS (`[data-settings-searching]` in internal.css).
 */
export const SearchScope = createContext<{ words: string[]; around: string }>({ words: [], around: '' })

/** Each setting's row name and page, noted as rows appear, so Changed lately can name them. */
export const SETTING_LABELS = new Map<keyof Settings, { label: string; group: string }>()

export const searchWords = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)

const holds = (words: string[], text: string) => {
  const haystack = text.toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** The values rows compare with their defaults, and whether only changed ones show. */
interface SettingValues {
  values: Settings | null
  changedOnly: boolean
  reset: (key: keyof Settings) => void
}
const Values = createContext<SettingValues>({ values: null, changedOnly: false, reset: () => {} })

export function SearchProvider({ words, values, children }: { words: string[]; values?: SettingValues; children: ReactNode }) {
  return (
    <Values.Provider value={values ?? { values: null, changedOnly: false, reset: () => {} }}>
      <SearchScope.Provider value={{ words, around: '' }}>{children}</SearchScope.Provider>
    </Values.Provider>
  )
}

/** Adds words that rows inside count as their own, like their section's title. */
function Around({ text, children }: { text: string; children: ReactNode }) {
  const scope = useContext(SearchScope)
  return <SearchScope.Provider value={{ words: scope.words, around: `${scope.around} ${text}` }}>{children}</SearchScope.Provider>
}

/** Whether something with this text shows under the current search. */
export function useShown(text: string): boolean {
  const { words, around } = useContext(SearchScope)
  return words.length === 0 || holds(words, `${around} ${text}`)
}

/** A page of settings. `titled` shows its name over it, as search results from several pages do; alone, the page's header names it. */
export function Group({ id, title, titled = true, children }: { id: string; title: string; titled?: boolean; children: ReactNode }) {
  const [keys, setKeys] = useState<(keyof Settings)[]>([])
  const register = useCallback((key: keyof Settings, on: boolean) => setKeys((current) => (on ? (current.includes(key) ? current : [...current, key]) : current.filter((other) => other !== key))), [])
  const { values, changedOnly, reset } = useContext(Values)
  const { words } = useContext(SearchScope)
  const changed = values ? keys.filter((key) => isChangedSetting(key, values[key])) : []
  return (
    <GroupScope.Provider value={{ id, register }}>
      <div data-settings-group={id} className="flex flex-col gap-6">
        {titled && <h2>{title}</h2>}
        <Around text={title}>{children}</Around>
        {/* A quiet way back to how scTerra comes, for this page only, asking first. */}
        {words.length === 0 && !changedOnly && changed.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-sm text-ink-2">
            <span>
              {changed.length} {changed.length === 1 ? 'setting' : 'settings'} on this page {changed.length === 1 ? 'differs' : 'differ'} from the defaults.
            </span>
            <ConfirmButton variant="ghost" size="sm" confirmLabel={`Reset ${changed.length === 1 ? 'it' : `all ${changed.length}`}?`} onConfirm={() => changed.forEach(reset)}>
              Reset this page to defaults
            </ConfirmButton>
          </div>
        )}
      </div>
    </GroupScope.Provider>
  )
}

/** A group of settings. `untitled` leaves its heading to the one setting in it (`heading`), so the same word isn't there twice. */
export function Section({ title, untitled = false, description, keywords = '', children }: { title: string; untitled?: boolean; description?: ReactNode; keywords?: string; children: ReactNode }) {
  return (
    <Card data-settings-section title={untitled ? undefined : title} label={title} description={description} flush>
      <Around text={`${title} ${keywords}`}>{children}</Around>
    </Card>
  )
}

/** A setting's own control, not the Reset button beside a changed one. */
export const controlOf = (row: HTMLElement) =>
  row.querySelector<HTMLElement>('[role="switch"], select, input, textarea, [role="radio"][tabindex="0"]') ?? row.querySelector<HTMLElement>('button:not([aria-label^="Reset"])')

/** A row's place on its page, for an address to lead to (#colour/set-accentTint). */
export const rowId = (label: string, setting?: keyof Settings) => `set-${setting ?? label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

/**
 * A setting: its name and what it does on the left, its control on the right. `wide` puts a control that needs
 * the width, such as pictures to pick from, under them. `heading` shows in place of its name where the row is
 * all there is to its section.
 */
export function Row({ label, heading, hint, keywords = '', tone, setting, written = false, wide = false, children }: { label: string; heading?: string; hint?: ReactNode; keywords?: string; tone?: 'danger'; setting?: keyof Settings; /** It holds what the person wrote, which no reset takes away. */ written?: boolean; wide?: boolean; children?: ReactNode }) {
  const shown = useShown(`${label} ${typeof hint === 'string' ? hint : ''} ${keywords}`)
  const { values, changedOnly, reset } = useContext(Values)
  const { words } = useContext(SearchScope)
  const scope = useContext(GroupScope)
  const register = scope?.register
  useEffect(() => {
    if (!setting || !register || written) return
    register(setting, true)
    return () => register(setting, false)
  }, [setting, register, written])
  useEffect(() => {
    if (setting && scope && !written && !SETTING_LABELS.has(setting)) SETTING_LABELS.set(setting, { label, group: scope.id })
  }, [setting, scope, written, label])
  const changed = !!setting && !!values && isChangedSetting(setting, values[setting])
  if (!shown || (changedOnly && !changed)) return null
  // In search results the name leads to the setting on its own page.
  const jumps = !!scope && (words.length > 0 || changedOnly)
  const id = rowId(label, setting)
  const back = changed && !written && (
    <IconButton
      size="sm"
      label={`Reset ${label} to default`}
      onClick={(event) => {
        reset(setting!)
        // It goes once pressed, so the keyboard moves on to what it reset.
        if (event.detail === 0) controlOf(event.currentTarget.closest<HTMLElement>('[data-setting]')!)?.focus()
      }}
    >
      <RotateCcw aria-hidden size={14} />
    </IconButton>
  )
  return (
    // Wraps rather than squeezing the words, so a wide control drops under them in a narrow window.
    <div id={id} data-setting data-setting-label={label} className={cx('-mx-2 flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-md px-2 py-2', wide ? 'gap-y-3' : '[&>*:last-child:not(:first-child)]:shrink-0', heading && 'min-h-0 pt-0')}>
      <div className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
        <div className={cx(tone === 'danger' && 'text-danger')} role={tone === 'danger' ? 'alert' : undefined}>
          {jumps ? (
            <button type="button" data-result="" title="Show it on its page" className="sc-link text-left" onClick={() => dispatchEvent(new CustomEvent<SettingJump>(JUMP_TO_SETTING, { detail: { group: scope!.id, label, id } }))}>
              {label}
            </button>
          ) : heading ? (
            <h2 className="text-lg leading-[1.3] tracking-[-0.01em]">{heading}</h2>
          ) : (
            label
          )}
        </div>
        {hint && <div className="max-w-[60ch] text-sm text-ink-2">{hint}</div>}
      </div>
      {wide ? (
        <>
          {back}
          <div className="w-full">{children}</div>
        </>
      ) : (
        // One box whether or not it's changed: a control put in another as it's first changed would be made anew, and lose the keyboard.
        <div className={back ? 'flex items-center gap-1' : 'contents [&>*]:shrink-0'}>
          {back}
          {children}
        </div>
      )}
    </div>
  )
}

/** A row that only leads to another scTerra page. */
export function LinkRow({ label, hint, address, keywords }: { label: string; hint: string; address: string; keywords?: string }) {
  return (
    <Row label={label} hint={hint} keywords={keywords}>
      <Button onClick={() => void window.scbInternal.invoke('browser:open', address)}>Open</Button>
    </Row>
  )
}

/** Anything in a section that isn't a plain row, shown while its words hold for the search. */
export function Searchable({ text, settings = [], children }: { text: string; /** What it holds, so "Changed only" can tell whether to show it. */ settings?: (keyof Settings)[]; children: ReactNode }) {
  const shown = useShown(text)
  const { values, changedOnly } = useContext(Values)
  if (!shown || (changedOnly && !settings.some((key) => values && isChangedSetting(key, values[key])))) return null
  return (
    <div data-setting className="flex flex-col">
      {children}
    </div>
  )
}

/** The same width everywhere, so the choices line up in a column down the page. Its words are as long in compact spacing, so it's as wide. */
export function RowSelect(props: ComponentProps<typeof Select>) {
  return <Select {...props} className="sc-row-select w-[16rem] max-w-full shrink-0" />
}

/** A set of on-or-off choices in one row, instead of a row and a switch for each. */
export function ChipToggles<T extends string>({ label, options, isOn, onToggle }: { label: string; options: readonly { id: T; name: string }[]; isOn: (id: T) => boolean; onToggle: (id: T, on: boolean) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap justify-end gap-1.5">
      {options.map((option) => {
        const on = isOn(option.id)
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(option.id, !on)}
            className={cx('flex h-9 items-center gap-1.5 rounded-sm px-3 text-sm transition-colors', on ? 'bg-accent-soft font-semibold text-on-accent-soft hover:bg-soft-hover' : 'bg-raised text-ink-nav hover:bg-soft-hover')}
          >
            {on && <Icon name="tick" size={14} />}
            {option.name}
          </button>
        )
      })}
    </div>
  )
}

const ago = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'Yesterday' : days < 30 ? `${days} days ago` : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/**
 * With Changed only on, the few settings changed most lately, newest first, each with when, a link
 * to it on its page and Reset, above the full list by page.
 */
export function ChangedLately({ values, reset }: { values: Settings; reset: (key: keyof Settings) => void }) {
  const [times, setTimes] = useState<Record<string, number>>({})
  // Rows name themselves as they appear, just after this does, so it looks again a moment later.
  const [, setNamed] = useState(0)
  useEffect(() => {
    void window.scbInternal.invoke('settings:changed-at').then(setTimes, () => undefined)
    const timer = setTimeout(() => setNamed((n) => n + 1), 0)
    return () => clearTimeout(timer)
  }, [values])
  const recent = Object.entries(times)
    .filter(([key]) => SETTING_LABELS.has(key as keyof Settings) && isChangedSetting(key as keyof Settings, values[key as keyof Settings]))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
  if (recent.length === 0) return null
  return (
    <Card title="Changed lately" flush>
      <ul className="flex flex-col">
        {recent.map(([key, at]) => {
          const { label, group } = SETTING_LABELS.get(key as keyof Settings)!
          return (
            <li key={key} className={CARD_ROW}>
              <span className="min-w-0 flex-1 truncate">
                <button type="button" title="Show it on its page" className="sc-link" onClick={() => dispatchEvent(new CustomEvent<SettingJump>(JUMP_TO_SETTING, { detail: { group, label, id: rowId(label, key as keyof Settings) } }))}>
                  {label}
                </button>
              </span>
              <span className={ROW_END}>{ago(at)}</span>
              <IconButton size="sm" label={`Reset ${label} to default`} onClick={() => reset(key as keyof Settings)}>
                <RotateCcw aria-hidden size={14} />
              </IconButton>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
