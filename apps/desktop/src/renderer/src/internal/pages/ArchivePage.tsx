import { CalendarClock, Columns2, Layers, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSlashSearch } from '../useSlashSearch'
import { Button, Chip, cx, IconButton, Input, Select } from '@scbrowser/ui'
import { ARCHIVE_CHOICES, MAX_ROUTINES, routineLabel, type ArchivedTab, type ClosedGroup, type Routine, type Settings, type SnoozedTab } from '@scbrowser/shared'
import { api } from '../api'
import { Card } from '../Card'
import { EmptyState, NoMatches } from '../EmptyState'
import { ConfirmButton } from '../ConfirmButton'
import { IconTile } from '../IconTile'
import { CARD_ROW, LIST, LIST_LABEL, ROW, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { ON_LIT_ROW, RowButtons } from '../RowButtons'
import { SiteTile } from '../SiteTile'
import { cleanError } from '../useStudy'
import { siteLabel } from '../../shared/urls'

const dayLabel = (time: number) => new Date(time).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const choiceLabel = (days: number) => (days === 0 ? 'Never' : days === 1 ? 'After a day unused' : `After ${days} days unused`)

const tabCount = (count: number) => `${count} ${count === 1 ? 'tab' : 'tabs'}`

const DAYS = [
  { day: 1, label: 'M', name: 'Monday' },
  { day: 2, label: 'T', name: 'Tuesday' },
  { day: 3, label: 'W', name: 'Wednesday' },
  { day: 4, label: 'T', name: 'Thursday' },
  { day: 5, label: 'F', name: 'Friday' },
  { day: 6, label: 'S', name: 'Saturday' },
  { day: 0, label: 'S', name: 'Sunday' }
]

/** When a tab set opens by itself: days, a time, and the workspace to open it in. */
function RoutineEditor({ routine, workspaces, onSave, onRemove, onClose }: { routine: Routine | null; workspaces: { id: string; name: string }[]; onSave: (routine: Pick<Routine, 'days' | 'time' | 'workspace'>) => void; onRemove: () => void; onClose: () => void }) {
  const [days, setDays] = useState<number[]>(routine?.days ?? [1, 2, 3, 4, 5])
  const [time, setTime] = useState(routine?.time ?? '09:00')
  const [workspace, setWorkspace] = useState<string | null>(routine?.workspace ?? null)
  return (
    // Under the set's name, past its tile.
    <div className="flex flex-col gap-3 pt-1 pb-4 pl-11">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="group" aria-label="Days" className="flex gap-1">
          {DAYS.map(({ day, label, name }) => (
            <Chip key={day} on={days.includes(day)} aria-label={name} title={name} className={cx('w-9 justify-center', !days.includes(day) && 'bg-raised')} onClick={() => setDays(days.includes(day) ? days.filter((one) => one !== day) : [...days, day])}>
              {label}
            </Chip>
          ))}
        </div>
        <label className="flex items-center gap-2">
          at
          <Input type="time" aria-label="Time" className="w-auto!" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        {workspaces.length > 1 && (
          <label className="flex min-w-0 items-center gap-2">
            in
            <Select aria-label="Workspace" className="max-w-56 min-w-0" value={workspace ?? ''} onChange={(e) => setWorkspace(e.target.value || null)}>
              <option value="">Whichever is open</option>
              {workspaces.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      <p className="max-w-[60ch] text-sm text-ink-2">It opens once a day at that time while scTerra is open, or when you open scTerra within three hours of it.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={days.length === 0 || !/^\d\d:\d\d$/.test(time)} onClick={() => onSave({ days: [...days].sort(), time, workspace })}>
          Save
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        {routine && (
          <Button variant="ghost" size="sm" onClick={onRemove}>
            Stop opening it
          </Button>
        )}
      </div>
    </div>
  )
}

/** Named sets of the tabs open now, to open again whenever. Opening one keeps it on the list. */
function SavedTabSets() {
  const [sets, setSets] = useState<ClosedGroup[]>([])
  const [name, setName] = useState('')
  const [routines, setRoutines] = useState<Routine[]>([])
  const [workspaces, setWorkspaces] = useState<{ id: string; name: string }[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(() => {
    void api().invoke('tabsets:list').then(setSets)
    void api().invoke('settings:get').then((settings) => setRoutines(settings.routines))
    void api().invoke('workspaces:list').then(setWorkspaces)
  }, [])
  useEffect(load, [load])
  // From the saved list, not this page's copy: a timetable may have run since the page loaded (and
  // marked itself done for today), or changed in another tab, and the old copy would undo that.
  const saveRoutines = (change: (current: Routine[]) => Routine[]) =>
    void api()
      .invoke('settings:get')
      .then((settings) => {
        const next = change(settings.routines)
        setRoutines(next)
        return api().invoke('settings:set', { routines: next })
      })
  return (
    <Card title="Tab sets" label="Saved tab sets" description="The open tabs, saved to open together again, by hand or at set times." bodyClassName="flex flex-col gap-3">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          setProblem(null)
          void api()
            .invoke('tabsets:save', name)
            .then((saved) => {
              if (!saved) return setProblem('No web pages are open to save.')
              setName('')
              load()
            })
            .catch((error: unknown) => setProblem(cleanError(error)))
        }}
      >
        <Input aria-label="Name for this set of tabs" className="min-w-0 flex-1" maxLength={80} placeholder="Save the open tabs as…" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" disabled={!name.trim()}>
          Save
        </Button>
      </form>
      {problem && (
        <p role="alert" className="sc-error mt-0">
          {problem}
        </p>
      )}
      {sets.length > 0 && (
        <ul className="flex flex-col">
          {sets.map((set) => {
            const routine = routines.find((one) => one.setId === set.id) ?? null
            const where = routine?.workspace ? workspaces.find((one) => one.id === routine.workspace)?.name : null
            return (
              <li key={set.id} className="flex flex-col">
                <div className={CARD_ROW}>
                  <IconTile>{set.split ? <Columns2 size={18} /> : <Layers size={18} />}</IconTile>
                  <span className={ROW_TEXT}>
                    <span className={ROW_TITLE}>{set.name}</span>
                    <span className={ROW_META}>
                      {set.split ? 'Split view' : tabCount(set.tabs.length)}
                      {routine && (
                        <>
                          {' · '}
                          <span>
                            Opens {routineLabel(routine).replace(/^(Every day|Weekends)/, (words) => words.toLowerCase())}
                            {where ? ` in ${where}` : ''}
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  <RowButtons
                    panel
                    kept={
                      <Button size="sm" className={ON_LIT_ROW} onClick={() => void api().invoke('tabsets:open', set.id)}>
                        Open
                      </Button>
                    }
                  >
                    <IconButton size="sm" aria-expanded={editing === set.id} label={routine ? `Change when ${set.name} opens` : `Set a timetable for ${set.name}`} onClick={() => setEditing(editing === set.id ? null : set.id)}>
                      <CalendarClock size={16} />
                    </IconButton>
                    <IconButton size="sm" label={`Remove ${set.name}`} onClick={() => void api().invoke('tabsets:remove', set.id).then(load)}>
                      <X size={14} />
                    </IconButton>
                  </RowButtons>
                </div>
                {editing === set.id && (
                  <RoutineEditor
                    routine={routine}
                    workspaces={workspaces}
                    onClose={() => setEditing(null)}
                    onRemove={() => {
                      saveRoutines((current) => current.filter((one) => one.setId !== set.id))
                      setEditing(null)
                    }}
                    onSave={(chosen) => {
                      saveRoutines((current) => [...current.filter((one) => one.setId !== set.id), { setId: set.id, ...chosen, lastRun: current.find((one) => one.setId === set.id)?.lastRun ?? null }].slice(-MAX_ROUTINES))
                      setEditing(null)
                    }}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

/** Tabs closed after going unused, or by hand, to bring back. */
export function ArchivePage() {
  const searchBox = useRef<HTMLInputElement>(null)
  useSlashSearch(searchBox)
  const [tabs, setTabs] = useState<ArchivedTab[]>([])
  const [query, setQuery] = useState('')
  const [after, setAfter] = useState<Settings['archiveAfterDays'] | null>(null)
  const [groups, setGroups] = useState<ClosedGroup[]>([])
  const [snoozed, setSnoozed] = useState<SnoozedTab[]>([])
  const load = useCallback(() => {
    void api().invoke('snooze:list').then(setSnoozed)
    void api().invoke('archive:list').then(setTabs)
    void api().invoke('groups:closed').then(setGroups)
  }, [])
  useEffect(() => {
    load()
    void api().invoke('settings:get').then((settings) => setAfter(settings.archiveAfterDays))
    // Tabs are archived in the background, so it looks again when the page comes back into view.
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [load])

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return needle ? tabs.filter((tab) => `${tab.title} ${tab.url}`.toLowerCase().includes(needle)) : tabs
  }, [tabs, query])
  const days = Map.groupBy(shown, (tab) => dayLabel(tab.archivedAt))

  return (
    <>
      <SavedTabSets />
      {snoozed.length > 0 && (
        <Card plain title="Snoozed tabs" flush>
          <ul className={LIST}>
            {snoozed.map((tab) => {
              const name = tab.title || siteLabel(tab.url)
              return (
                <li key={tab.id} className={ROW}>
                  <SiteTile name={name} />
                  <span className={ROW_TEXT}>
                    <button type="button" className={cx(ROW_LINK, ROW_TITLE, 'max-w-full text-left')} title={tab.url} onClick={() => void api().invoke('snooze:wake', tab.id).then(load)}>
                      {name}
                    </button>
                    <span className={ROW_META}>
                      {tab.wakeHost ? `Back when you open ${tab.wakeHost}` : `Back ${new Date(tab.wakeAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}
                      {tab.group ? ` · into ${tab.group}` : ''}
                    </span>
                  </span>
                  <RowButtons>
                    <Button size="sm" onClick={() => void api().invoke('snooze:wake', tab.id).then(load)}>
                      Open now
                    </Button>
                    <IconButton size="sm" label={`Forget ${name}`} onClick={() => void api().invoke('snooze:remove', tab.id).then(load)}>
                      <X size={14} />
                    </IconButton>
                  </RowButtons>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
      {groups.length > 0 && (
        <Card plain title="Closed tab groups" flush>
          <ul className={LIST}>
            {groups.map((group) => (
              <li key={group.id} className={ROW}>
                <IconTile>
                  <Layers size={18} />
                </IconTile>
                <span className={ROW_TEXT}>
                  <button type="button" className={cx(ROW_LINK, ROW_TITLE, 'max-w-full text-left')} title={group.tabs.map((tab) => tab.title || tab.url).join('\n')} onClick={() => void api().invoke('groups:reopen', group.id).then(load)}>
                    {group.name}
                  </button>
                  <span className={ROW_META}>
                    {tabCount(group.tabs.length)} · {new Date(group.closedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  </span>
                </span>
                <RowButtons>
                  <Button size="sm" onClick={() => void api().invoke('groups:reopen', group.id).then(load)}>
                    Reopen
                  </Button>
                  <IconButton size="sm" label="Forget this group" onClick={() => void api().invoke('groups:forget', group.id).then(load)}>
                    <X size={14} />
                  </IconButton>
                </RowButtons>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {/* The setting that fills the list, over the list. */}
      <section aria-label="Archive options" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-2">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-lg leading-[1.3] tracking-[-0.01em]">Archive unused tabs</h2>
          <p className="max-w-[60ch] pt-1 text-sm text-ink-2">Closes tabs you haven't looked at in a while and keeps them here. Pinned tabs, tabs playing sound and scTerra's own pages always stay.</p>
        </div>
        {after !== null && (
          <Select
            aria-label="Archive unused tabs"
            value={after}
            onChange={(e) => {
              const archiveAfterDays = Number(e.target.value) as Settings['archiveAfterDays']
              setAfter(archiveAfterDays)
              void api().invoke('settings:set', { archiveAfterDays })
            }}
          >
            {ARCHIVE_CHOICES.map((days) => (
              <option key={days} value={days}>
                {choiceLabel(days)}
              </option>
            ))}
          </Select>
        )}
      </section>
      {tabs.length > 0 && (
        <div className="flex gap-2">
          <Input ref={searchBox} aria-label="Search archived tabs" placeholder="Search archived tabs" className="min-w-0 flex-1" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ConfirmButton confirmLabel="Clear the archive?" onConfirm={() => void api().invoke('archive:clear').then(load)}>
            Clear all
          </ConfirmButton>
        </div>
      )}
      {tabs.length === 0 && <EmptyState>Right-click a tab and pick Archive tab, or choose above when unused tabs archive themselves.</EmptyState>}
      {tabs.length > 0 && shown.length === 0 && <NoMatches />}
      {[...days].map(([day, entries]) => (
        <section key={day} aria-label={day} className="flex flex-col">
          <h2 className={cx(LIST_LABEL, 'sc-page-fill sticky top-0 z-10 py-1.5')}>{day}</h2>
          <ul className={LIST}>
            {entries.map((tab) => {
              const name = tab.title || tab.url
              return (
                <li key={tab.id} className={ROW}>
                  <SiteTile name={name} />
                  <span className={ROW_TEXT}>
                    <button type="button" className={cx(ROW_LINK, ROW_TITLE, 'max-w-full text-left')} onClick={() => void api().invoke('archive:restore', tab.id).then(load)}>
                      {name}
                    </button>
                    <span className={ROW_META}>{siteLabel(tab.url)}</span>
                  </span>
                  <RowButtons>
                    <Button size="sm" onClick={() => void api().invoke('archive:restore', tab.id).then(load)}>
                      Reopen
                    </Button>
                    <IconButton size="sm" label="Remove from archive" onClick={() => void api().invoke('archive:remove', tab.id).then(load)}>
                      <X size={14} />
                    </IconButton>
                  </RowButtons>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </>
  )
}
