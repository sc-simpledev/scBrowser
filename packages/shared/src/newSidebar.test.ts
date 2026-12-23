import { describe, expect, it } from 'vitest'
import { NO_SWIPE, nextToRead, shortWhen, swiped, tabRuns, type Swipe } from './newSidebar'
import type { ReadingItem } from './readingList'

const saved = (id: string, more: Partial<ReadingItem> = {}): ReadingItem => ({ id, url: `https://a.example/${id}`, title: id, addedAt: 0, readAt: null, summary: null, ...more })

describe('nextToRead', () => {
  it('offers what was started first, then the newest, and nothing that’s been read', () => {
    const items = [saved('new'), saved('done', { readAt: 5 }), saved('half', { readAt: 5, progress: 0.4 }), saved('older')]
    expect(nextToRead(items, 3).map(({ id }) => id)).toEqual(['half', 'new', 'older'])
    expect(nextToRead(items, 1).map(({ id }) => id)).toEqual(['half'])
  })
})

describe('tabRuns', () => {
  it('keeps the tabs’ order, a group at a time, and counts pinned ones in their places', () => {
    const tab = (id: number, group: string | null = null, pinned = false) => ({ id, group, pinned })
    const runs = tabRuns([tab(1, null, true), tab(2), tab(3, 'Essay'), tab(4, 'Essay'), tab(5), tab(6, 'Trip')])
    expect(runs.map((run) => [run.group, run.tabs.map(({ tab, index }) => [tab.id, index])])).toEqual([
      [null, [[2, 1]]],
      ['Essay', [[3, 2], [4, 3]]],
      [null, [[5, 4]]],
      ['Trip', [[6, 5]]]
    ])
    expect(tabRuns([])).toEqual([])
  })
})

describe('swiped', () => {
  /** Feeds in steps 16 ms apart, starting at `from`, and gives every move it made. */
  const go = (swipe: Swipe, steps: [number, number][], from = 0) => {
    const moves: number[] = []
    steps.forEach(([x, y], index) => {
      const next = swiped(swipe, x, y, from + index * 16)
      swipe = next.swipe
      if (next.step) moves.push(next.step)
    })
    return { swipe, moves }
  }

  it('moves once for a swipe, however long its momentum goes on', () => {
    expect(go(NO_SWIPE, Array.from({ length: 60 }, () => [20, 1])).moves).toEqual([1])
    expect(go(NO_SWIPE, Array.from({ length: 60 }, () => [-20, 1])).moves).toEqual([-1])
  })

  it('takes a new one after a pause', () => {
    const first = go(NO_SWIPE, Array.from({ length: 10 }, () => [20, 0]))
    expect(go(first.swipe, Array.from({ length: 10 }, () => [20, 0]), 1000).moves).toEqual([1])
  })

  it('leaves scrolling, a nudge and a change of mind alone', () => {
    expect(go(NO_SWIPE, Array.from({ length: 60 }, () => [3, 40])).moves).toEqual([])
    expect(go(NO_SWIPE, [[20, 0], [20, 0]]).moves).toEqual([])
    expect(go(NO_SWIPE, [[30, 0], [30, 0], [-30, 0], [-30, 0]]).moves).toEqual([])
  })
})

describe('shortWhen', () => {
  const now = new Date(2026, 11, 23, 15, 0).getTime()
  const at = (...when: [number, number, number, number?, number?]) => shortWhen(new Date(...when).getTime(), now, 'en-GB')

  it('says as little as says it', () => {
    expect(at(2026, 11, 23, 9, 5)).toBe('9:05')
    expect(at(2026, 11, 22, 23, 59)).toBe('Yesterday')
    expect(at(2026, 11, 24, 8, 30)).toBe('Tomorrow, 8:30')
    expect(at(2026, 11, 19, 8)).toBe('Saturday')
    expect(at(2026, 11, 28, 8)).toBe('Monday')
    expect(at(2026, 10, 2, 8)).toBe('2 Nov')
    expect(at(2025, 10, 2, 8)).toBe('2 Nov 2025')
  })
})
