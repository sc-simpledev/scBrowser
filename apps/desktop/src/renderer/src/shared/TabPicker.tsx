import { Check, Layers, Moon, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cx, IconButton } from '@scbrowser/ui'
import { MAX_MENTIONED_TABS } from '@scbrowser/shared'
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
    <div role="dialog" aria-label="Pick tabs to research" className="flex max-h-80 flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-2">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border pr-1 pl-3">
        <span className="min-w-0 flex-1 truncate font-medium">Research across tabs</span>
        {/* How many can go, once there are some to pick. */}
        {tabs && tabs.length > 0 && (
          <span className="text-xs text-text-faint tabular-nums">
            {picked.length} of {Math.min(MAX_MENTIONED_TABS, tabs.length)}
          </span>
        )}
        <IconButton size="sm" label="Done" onClick={onClose}>
          <X size={14} strokeWidth={1.75} />
        </IconButton>
      </header>
      {/* A whole group at once, as in "turn the tabs in Shopping into a table". */}
      {groups.length > 0 && tabs && (
        <div role="group" aria-label="Tab groups" className="flex shrink-0 flex-wrap gap-1.5 border-b border-border px-2.5 py-2">
          {groups.map((group) => {
            const members = tabs.filter((tab) => tab.group === group)
            const all = members.every((tab) => picked.includes(tab.id))
            return (
              <button
                key={group}
                type="button"
                aria-pressed={all}
                disabled={!all && full}
                onClick={() => onChange(toggleGroup(tabs, picked, group))}
                className={cx('flex h-6 max-w-48 items-center gap-1.5 rounded-sm border px-2 text-xs transition-colors disabled:opacity-50', all ? 'border-accent bg-accent/10 text-text' : 'border-border text-text-muted enabled:hover:bg-surface-hover enabled:hover:text-text')}
              >
                <Layers aria-hidden size={11} strokeWidth={1.75} className="shrink-0" />
                <span className="min-w-0 truncate">{group}</span>
                <span className="text-text-faint tabular-nums">{members.length}</span>
              </button>
            )
          })}
        </div>
      )}
      <ul className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto p-1">
        {tabs?.length === 0 && <li className="px-2 py-2 text-xs text-text-faint">No web pages are open in this window.</li>}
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
                className="flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-left transition-colors enabled:hover:bg-surface-hover disabled:opacity-50"
              >
                <span aria-hidden className={cx('grid size-4 shrink-0 place-items-center rounded-sm transition-colors', on ? 'bg-accent text-on-accent' : 'shadow-[0_0_0_1px_var(--sc-border-strong)]')}>
                  {on && <Check size={11} strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{tab.title || siteLabel(tab.url)}</span>
                  <span className="block truncate text-2xs text-text-faint">{siteLabel(tab.url)}</span>
                </span>
                {tab.isSleeping && <Moon aria-label="Asleep, loads when sent" size={12} strokeWidth={1.75} className="shrink-0 text-text-faint" />}
              </button>
            </li>
          )
        })}
      </ul>
      <p className="shrink-0 border-t border-border px-3 py-2 text-2xs text-text-faint">Each picked page is sent with your messages, and replies cite them with numbers you can click.</p>
    </div>
  )
}

/** The picked tabs, shown above the message box. */
export function PickedTabs({ tabs, onRemove }: { tabs: PickableTab[]; onRemove: (id: number) => void }) {
  if (tabs.length === 0) return null
  return (
    <ul aria-label="Tabs to research" className="flex flex-wrap gap-1.5">
      {tabs.map((tab, index) => (
        <li key={tab.id} className="flex h-6 max-w-60 items-center gap-1.5 rounded-sm border border-border bg-surface pr-0.5 pl-1.5 text-xs">
          <span className="font-medium text-link tabular-nums">{index + 1}</span>
          <span className="min-w-0 truncate">{tab.title || siteLabel(tab.url)}</span>
          <IconButton size="sm" label={`Stop researching ${tab.title || siteLabel(tab.url)}`} className="size-5" onClick={() => onRemove(tab.id)}>
            <X size={11} strokeWidth={2} />
          </IconButton>
        </li>
      ))}
    </ul>
  )
}
