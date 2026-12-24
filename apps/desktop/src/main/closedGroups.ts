import { randomUUID } from 'node:crypto'
import { MAX_CLOSED_GROUPS, type ClosedGroup } from '@scbrowser/shared'
import type { KeyValueRepo } from './storage/kv'

const KEY = 'tabs:closed-groups'

/**
 * Tab groups closed from their menu, or (under their own key) sets of tabs the person saved, newest
 * first. Kept on this computer and never synced.
 */
export class ClosedGroups {
  constructor(
    private readonly kv: KeyValueRepo,
    private readonly key = KEY
  ) {}

  list(): ClosedGroup[] {
    const saved = this.kv.get(this.key)
    return Array.isArray(saved) ? (saved as ClosedGroup[]) : []
  }

  add(name: string, tabs: ClosedGroup['tabs'], now = Date.now(), split = false): ClosedGroup | null {
    if (tabs.length === 0) return null
    const all = this.list()
    const saved = this.key !== KEY
    // Closing a group again replaces its older copy. Another of the same name, with a tab this one hasn't, isn't one.
    const urls = new Set(tabs.map((tab) => tab.url))
    const older = all.find((other) => other.name === name && (saved || other.tabs.every((tab) => urls.has(tab.url))))
    // Sets were saved to keep, so the oldest doesn't go to make room for a new one.
    if (saved && !older && all.length >= MAX_CLOSED_GROUPS) throw new Error(`You can keep ${MAX_CLOSED_GROUPS} sets of tabs. Remove one to save another.`)
    // The same id when it's saved over, as a timetable that opens the set knows it by that.
    const group: ClosedGroup = { id: older?.id ?? randomUUID(), name, closedAt: now, tabs, ...(split ? { split: true } : {}) }
    this.kv.set(this.key, [group, ...all.filter((other) => other !== older)].slice(0, MAX_CLOSED_GROUPS))
    return group
  }

  /** Takes it out of the list, to open it again. */
  take(id: string): ClosedGroup | null {
    const all = this.list()
    const found = all.find((group) => group.id === id) ?? null
    if (found) this.kv.set(this.key, all.filter((group) => group !== found))
    return found
  }

  clear(): void {
    this.kv.set(this.key, [])
  }
}
