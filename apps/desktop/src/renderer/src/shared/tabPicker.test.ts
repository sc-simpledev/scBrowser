import { describe, expect, it } from 'vitest'
import { toggleGroup, type PickableTab } from './TabPicker'

const tab = (id: number, group: string | null): PickableTab => ({ id, title: `Tab ${id}`, url: `https://example.com/${id}`, isSleeping: false, group })

describe('picking a whole tab group', () => {
  const tabs = [tab(1, 'Shopping'), tab(2, 'Shopping'), tab(3, null), tab(4, 'Shopping'), tab(5, 'Work')]

  it('adds what is left of the group, after what was already picked', () => {
    expect(toggleGroup(tabs, [3, 2], 'Shopping')).toEqual([3, 2, 1, 4])
  })

  it('takes the whole group off once all of it is in', () => {
    expect(toggleGroup(tabs, [1, 5, 2, 4], 'Shopping')).toEqual([5])
  })

  it('adds only as many as still fit', () => {
    expect(toggleGroup(tabs, [5, 3], 'Shopping', 3)).toEqual([5, 3, 1])
    expect(toggleGroup(tabs, [5, 3, 1], 'Shopping', 3)).toEqual([5, 3, 1])
  })
})

describe('"/" to search', async () => {
  const { isSlashSearch } = await import('../internal/useSlashSearch')
  const key = (more: { key?: string; ctrlKey?: boolean; target?: { tagName: string; isContentEditable?: boolean } } = {}) => ({ key: '/', ctrlKey: false, metaKey: false, altKey: false, target: null, ...more }) as never

  it('jumps to the search from the page, but not while typing or with a modifier', () => {
    expect(isSlashSearch(key())).toBe(true)
    expect(isSlashSearch(key({ target: { tagName: 'BUTTON' } }))).toBe(true)
    expect(isSlashSearch(key({ target: { tagName: 'INPUT' } }))).toBe(false)
    expect(isSlashSearch(key({ target: { tagName: 'TEXTAREA' } }))).toBe(false)
    expect(isSlashSearch(key({ target: { tagName: 'DIV', isContentEditable: true } }))).toBe(false)
    expect(isSlashSearch(key({ ctrlKey: true }))).toBe(false)
    expect(isSlashSearch(key({ key: '?' }))).toBe(false)
  })
})
