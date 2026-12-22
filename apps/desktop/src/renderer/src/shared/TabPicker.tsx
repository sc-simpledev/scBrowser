import { Layers, Moon, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Chip, cx, Icon, IconButton } from '@scbrowser/ui'
import { MAX_MENTIONED_TABS } from '@scbrowser/shared'
import { ATTACHED } from './chatLook'
import { siteLabel } from './urls'

export interface PickableTab {
  id: number
  title: string
  url: string
  isSleeping: boolean
  /** The tab group it's in, so a whole group can be picked at once. */
  group?: string | null
}

/**
 * Picks or unpicks a whole group: all of it when any of it is left out (as many as still fit),
 * none of it when it's all in.
 */
export function toggleGroup(tabs: PickableTab[], picked: number[], group: string, max = MAX_MENTIONED_TABS): number[] {
  const members = tabs.filter((tab) => tab.group === group).map((tab) => tab.id)
  if (members.every((id) => picked.includes(id))) return picked.filter((id) => !members.includes(id))
  const room = Math.max(0, max - picked.length)
  return [...picked, ...members.filter((id) => !picked.includes(id)).slice(0, room)]
}

/** Open tabs to research, with a tick for each picked. Sleeping tabs load in the background when sent. */
export function TabPicker({ load, picked, onChange, onClose }: { load: () => Promise<PickableTab[]>; picked: number[]; onChange: (ids: number[]) => void; onClose: () => void }) {
  const [tabs, setTabs] = useState<PickableTab[] | null>(null)
  useEffect(() => void load().then(setTabs), [load])
  const full = picked.length >= MAX_MENTIONED_TABS
  const groups = [...new Set((tabs ?? []).map((tab) => tab.group).filter((name): name is string => !!name))]
  return (
    <div role="dialog" aria-label="Pick tabs to research" className="sc-popup flex max-h-96 flex-col overflow-hidden">
      <header className="flex shrink-0 items-center gap-3 pt-3 pr-2.5 pb-1 pl-5">
        <h2 className="min-w-0 flex-1 truncate text-lg! leading-[1.3]!">Research across tabs</h2>
        {/* How many can go, once there are some to pick. */}
        {tabs && tabs.length > 0 && (
          <span className="text-sm text-ink-2 tabular-nums">
            {picked.length} of {Math.min(MAX_MENTIONED_TABS, tabs.length)}
          </span>
        )}
        <IconButton label="Done" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </header>
      {/* A whole group at once, as in "turn the tabs in Shopping into a table". */}
      {groups.length > 0 && tabs && (
        <div role="group" aria-label="Tab groups" className="flex shrink-0 flex-wrap gap-1.5 px-5 py-1.5">
          {groups.map((group) => {
            const members = tabs.filter((tab) => tab.group === group)
            const all = members.every((tab) => picked.includes(tab.id))
            return (
              <Chip key={group} on={all} disabled={!all && full} onClick={() => onChange(toggleGroup(tabs, picked, group))} className="max-w-48">
                <Layers aria-hidden size={14} className="shrink-0" />
                <span className="min-w-0 truncate">{group}</span>
                <span className="tabular-nums">{members.length}</span>
              </Chip>
            )
          })}
        </div>
      )}
      <ul className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto px-3 py-1">
        {tabs?.length === 0 && <li className="px-2 py-2 text-ink-2">No web pages are open in this window.</li>}
        {tabs?.map((tab) => {
          const on = picked.includes(tab.id)
          return (
            <li key={tab.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={!on && full}
                onClick={() => onChange(on ? picked.filter((id) => id !== tab.id) : [...picked, tab.id])}
                className="flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left enabled:hover:bg-soft disabled:opacity-50"
              >
                <span aria-hidden className={cx('grid size-5 shrink-0 place-items-center rounded-xs', on ? 'bg-accent text-on-accent' : 'border-2 border-outline')}>
                  {on && <Icon name="tick" size={14} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{tab.title || siteLabel(tab.url)}</span>
                  <span className="block truncate text-sm text-ink-2">{siteLabel(tab.url)}</span>
                </span>
                {tab.isSleeping && <Moon aria-label="Asleep, loads when sent" size={14} className="shrink-0 text-ink-2" />}
              </button>
            </li>
          )
        })}
      </ul>
      <p className="shrink-0 px-5 pt-1 pb-4 text-sm text-ink-2">Each picked page is sent with your messages, and replies cite them with numbers you can click.</p>
    </div>
  )
}

/** The picked tabs, shown above the message box. */
export function PickedTabs({ tabs, onRemove }: { tabs: PickableTab[]; onRemove: (id: number) => void }) {
  if (tabs.length === 0) return null
  return (
    <ul aria-label="Tabs to research" className="flex flex-wrap gap-1.5">
      {tabs.map((tab, index) => (
        <li key={tab.id} className={cx(ATTACHED, 'h-9 pr-1 pl-2.5')}>
          <span className="font-semibold text-accent-ink tabular-nums">{index + 1}</span>
          <span className="min-w-0 truncate">{tab.title || siteLabel(tab.url)}</span>
          <IconButton size="sm" label={`Stop researching ${tab.title || siteLabel(tab.url)}`} onClick={() => onRemove(tab.id)}>
            <X size={14} />
          </IconButton>
        </li>
      ))}
    </ul>
  )
}
