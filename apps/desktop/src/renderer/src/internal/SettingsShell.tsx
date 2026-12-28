import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Icon, Input, Select } from '@scbrowser/ui'
import { DEFAULT_SETTINGS, type Settings } from '@scbrowser/shared'
import { api } from './api'
import { PageHeader } from './PageHeader'
import { announceSearching, type PageGroup, type PageParts } from './pageGroups'
import { ChangedLately, Group, JUMP_TO_SETTING, SearchProvider, searchWords, type SettingJump } from './settingsParts'
import { useSlashSearch } from './useSlashSearch'

export type Update = (patch: Partial<Settings>) => void
export type GroupPage = (props: { settings: Settings; update: Update }) => ReactNode

function SearchBox({ label, query, setQuery }: { label: string; query: string; setQuery: (query: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  useSlashSearch(input)
  return (
    <div role="search" className="relative">
      <Input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={label}
        className="pr-11 [&::-webkit-search-cancel-button]:hidden"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && query) {
            e.preventDefault()
            setQuery('')
          }
        }}
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery('')
            input.current?.focus()
          }}
          className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-sm text-ink-2 hover:bg-hover hover:text-ink"
        >
          <X aria-hidden size={16} />
        </button>
      )}
    </div>
  )
}

/** Shows where a part or a setting is, and gives a setting's control the keys. */
function flash(target: HTMLElement, block: ScrollLogicalPosition) {
  target.scrollIntoView({ block })
  target.classList.remove('sc-flash')
  void target.offsetWidth
  target.classList.add('sc-flash')
  if (!target.dataset.settingLabel) return
  // The setting's own control, not the Reset button beside a changed one.
  const control = target.querySelector<HTMLElement>('[role="switch"], select, input, textarea, [role="radio"][tabindex="0"]') ?? target.querySelector<HTMLElement>('button:not([aria-label^="Reset"])')
  control?.focus({ preventScroll: true })
}

/** Once what's just been asked for is on the page. */
const onceDrawn = (run: () => void) => requestAnimationFrame(() => requestAnimationFrame(run))

/**
 * What sc://settings and sc://design share: one part at a time, picked in the sidebar or by the address,
 * with a search over all of them, Changed only, and a way back to the default for each setting.
 */
export function SettingsShell({
  groups,
  pages,
  search,
  picker,
  also
}: {
  groups: PageParts
  pages: Record<string, GroupPage>
  /** The search box's name, and the narrow window's menu of parts. */
  search: string
  picker: string
  /** Another page's parts, found by this one's search as well. `prefix` is written before each id, and `address` is where they are. */
  also?: { prefix: string; address: string; groups: readonly PageGroup[]; pages: Record<string, GroupPage> }
}) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [query, setQuery] = useState('')
  const [changedOnly, setChangedOnly] = useState(false)
  const [nothingFound, setNothingFound] = useState(false)
  const group = groups.useGroup()
  const results = useRef<HTMLDivElement>(null)
  const words = searchWords(query)
  // Searching, or listing what's changed, shows matches from every part at once.
  const filtering = words.length > 0 || changedOnly

  useEffect(() => {
    const load = () => void api().invoke('settings:get').then(setSettings)
    load()
    // Settings change elsewhere too (the command palette, another settings tab). Read them again on
    // coming back, or a list such as the toolbar's buttons is saved from this page's old copy.
    const again = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', again)
    addEventListener('focus', again)
    return () => {
      document.removeEventListener('visibilitychange', again)
      removeEventListener('focus', again)
    }
  }, [])
  // #privacy/clear-data and the like: the page opens at that place, which flashes so the eye lands on it.
  const loaded = settings !== null
  useEffect(() => {
    if (!loaded) return
    const show = () => {
      const part = decodeURIComponent(location.hash.slice(1)).split('/')[1]
      if (!part) return
      onceDrawn(() => {
        const target = document.getElementById(part)
        if (target) flash(target, target.dataset.settingLabel ? 'center' : 'start')
      })
    }
    show()
    addEventListener('hashchange', show)
    return () => removeEventListener('hashchange', show)
  }, [loaded])
  // Picking a part in the sidebar leaves the search, and one opened by its address starts at the top.
  useEffect(() => {
    setQuery('')
    setChangedOnly(false)
    if (!location.hash.includes('/')) document.querySelector('main')?.scrollTo(0, 0)
  }, [group])
  useEffect(() => announceSearching(filtering), [filtering])
  // A search result's name was clicked: leave the search, open its part, and show where it is.
  useEffect(() => {
    const jump = (event: Event) => {
      const { group: target, label, id } = (event as CustomEvent<SettingJump>).detail
      if (also && target.startsWith(also.prefix)) return location.assign(`${also.address}#${target.slice(also.prefix.length)}/${id}`)
      setQuery('')
      setChangedOnly(false)
      if (target !== group) groups.open(target)
      onceDrawn(() => {
        const row = [...document.querySelectorAll<HTMLElement>('[data-setting-label]')].find((element) => element.dataset.settingLabel === label)
        if (row) flash(row, 'center')
      })
    }
    addEventListener(JUMP_TO_SETTING, jump)
    return () => removeEventListener(JUMP_TO_SETTING, jump)
  }, [group, groups, also])
  useLayoutEffect(() => setNothingFound(filtering && !results.current?.querySelector('[data-setting]')))

  if (!settings) return null

  const update: Update = (patch) => {
    // From the latest state, so two quick changes in a row both stick.
    setSettings((current) => (current ? { ...current, ...patch } : current))
    void api().invoke('settings:set', patch)
  }
  const reset = (key: keyof Settings) => {
    // Apps come back on only through the main process's warning, as from their own switch.
    if (key === 'appControl') return void api().invoke('apps:enable').then((on) => on && setSettings((current) => current && { ...current, appControl: true }))
    // The two are one choice where they're picked, so they go back together.
    if (key === 'accent' || key === 'ownAccent') return update({ accent: DEFAULT_SETTINGS.accent, ownAccent: DEFAULT_SETTINGS.ownAccent })
    update({ [key]: DEFAULT_SETTINGS[key] })
  }
  const props = { settings, update }
  const { list } = groups
  const shown = list.find(({ id }) => id === group)!
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={filtering ? (changedOnly && words.length === 0 ? 'Changed settings' : 'Search results') : shown.title}
        actions={
          <div className="flex min-w-0 flex-wrap items-center gap-2 max-[720px]:w-full">
            <div className="w-[13rem] max-[720px]:w-full">
              <SearchBox label={search} query={query} setQuery={setQuery} />
            </div>
            <Button aria-pressed={changedOnly} className="aria-pressed:bg-accent-soft" onClick={() => setChangedOnly(!changedOnly)}>
              {changedOnly && <Icon name="tick" size={14} />}
              Changed only
            </Button>
            {/* A sidebar of icons alone, as in a narrow window, has no room for the parts of this page. */}
            <Select aria-label={picker} className="hidden slim:block" value={group} onChange={(e) => groups.open(e.target.value)}>
              {list.map(({ id, title }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </Select>
          </div>
        }
      />
      <SearchProvider words={words} values={{ values: settings, changedOnly, reset }}>
        <div ref={results} data-settings-searching={filtering ? '' : undefined} className="flex flex-col gap-10">
          {changedOnly && words.length === 0 && <ChangedLately values={settings} reset={reset} />}
          {list.filter(({ id }) => filtering || group === id).map(({ id, title }) => {
            const Page = pages[id]!
            return (
              <Group key={id} id={id} title={title} titled={filtering}>
                <Page {...props} />
              </Group>
            )
          })}
          {filtering &&
            also?.groups.map(({ id, title }) => {
              const Page = also.pages[id]!
              return (
                <Group key={id} id={`${also.prefix}${id}`} title={`Design: ${title}`}>
                  <Page {...props} />
                </Group>
              )
            })}
        </div>
      </SearchProvider>
      {nothingFound && (
        <p role="status" className="text-ink-2">
          {words.length > 0 ? `No ${changedOnly ? 'changed ' : ''}settings match “${query.trim()}”.` : 'Everything is as scTerra comes. Settings you change show up here, each with a button to put it back.'}
        </p>
      )}
    </div>
  )
}
