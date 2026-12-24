import { describe, expect, it, vi } from 'vitest'
import type { BookmarkGroup } from '@scbrowser/shared'
import { folderTargets } from './pages/BookmarksPage'
import { stepSuggestion } from './pages/NewTabPage'
import { keptSummary } from './pages/AssistantPage'
import { typedAddress } from './pages/SettingsExtras'

// Terra Code's screen loads xterm, which needs a browser; nothing here uses it.
vi.mock('./code/CodeWorkspace', () => ({ CodeWorkspace: () => null }))

describe('keptSummary', () => {
  const said = (count: number) => Array.from({ length: count }, (_, index) => ({ role: index % 2 ? ('assistant' as const) : ('user' as const), content: `message ${index}` }))
  const summary = { text: 'Earlier on', upTo: 4 }

  it('keeps the summary while every message it stands for is still there', () => {
    expect(keptSummary(said(6), summary)).toBe(summary)
    expect(keptSummary(said(4), summary)).toBe(summary)
  })

  it('drops it once an edit cuts into those messages, so the next one is still sent', () => {
    expect(keptSummary(said(2), summary)).toBeNull()
  })

  it("doesn't count replies that failed", () => {
    const turns = [...said(3), { role: 'assistant' as const, content: 'partial', error: 'Cut off' }]
    expect(keptSummary(turns, summary)).toBeNull()
  })

  it('has nothing to keep without a summary', () => {
    expect(keptSummary(said(6), null)).toBeNull()
  })
})

describe('stepSuggestion', () => {
  it('goes to the last row on Up, and the first on Down, when none is picked yet', () => {
    expect(stepSuggestion(-1, 4, false)).toBe(3)
    expect(stepSuggestion(-1, 4, true)).toBe(0)
    expect(stepSuggestion(-1, 1, false)).toBe(0)
  })

  it('wraps round at both ends', () => {
    expect(stepSuggestion(0, 4, false)).toBe(3)
    expect(stepSuggestion(3, 4, true)).toBe(0)
    expect(stepSuggestion(2, 4, false)).toBe(1)
  })

  it('picks nothing in an empty list', () => {
    expect(stepSuggestion(0, 0, true)).toBe(-1)
  })
})

const group = (id: number, name: string, parentId: number | null): BookmarkGroup => ({ id, name, parentId }) as BookmarkGroup

describe('folderTargets', () => {
  it('leaves out the folder and what is inside it, but not another folder of the same name', () => {
    // Two browsers imported, each with its own "Imported" folder holding a "Work" folder.
    const groups = [group(1, 'Imported', null), group(2, 'Work', 1), group(3, 'Imported', null), group(4, 'Work', 3)]
    const targets = folderTargets(groups[0]!, groups).map((entry) => entry.group.id)
    expect(targets).toEqual([3, 4])
  })

  it('offers everything outside a nested folder, including its parent', () => {
    const groups = [group(1, 'A', null), group(2, 'B', 1), group(3, 'C', 2), group(4, 'D', 1)]
    expect(folderTargets(groups[1]!, groups).map((entry) => entry.group.id)).toEqual([1, 4])
  })
})

describe('typedAddress', () => {
  it('takes a site with a port, whose name isn’t a scheme', () => {
    expect(typedAddress('example.com/start')).toBe('https://example.com/start')
    expect(typedAddress(' nas.home:5000 ')).toBe('https://nas.home:5000')
    expect(typedAddress('localhost:3000/app')).toBe('http://localhost:3000/app')
    expect(typedAddress('http://localhost:3000')).toBe('http://localhost:3000')
    for (const other of ['', 'mailto:sam@example.com', 'javascript:alert(1)', 'two words']) expect(typedAddress(other)).toBeNull()
  })
})
