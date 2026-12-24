import { describe, expect, it } from 'vitest'
import { canGroupTabs, dropSpot, droppedLink, isBookmarkDrop, isBookmarkPlace, tabDragStep } from './dropping'
import { MAX_ADDRESS_CHARS } from './url'
import type { TabState } from './tabs'

const tab = (id: number, more: Partial<TabState> = {}) => ({ id, pinned: false, group: null, ...more }) as TabState

describe('a link dropped on the bookmarks', () => {
  it('takes its name from the words of the link', () => {
    expect(droppedLink({ list: 'https://a.dev/x', plain: 'https://a.dev/x', anchor: { url: 'https://a.dev/x', title: '  The \n docs ' } })).toEqual({ url: 'https://a.dev/x', title: 'The docs' })
  })

  it('finds a script button’s code, which Chromium leaves out of the address', () => {
    const code = "javascript:document.title='ran'"
    expect(droppedLink({ list: 'about:blank#blocked', plain: code, anchor: { url: code, title: 'Rename page' } })).toEqual({ url: code, title: 'Rename page' })
    expect(droppedLink({ list: 'about:blank#blocked', plain: code, anchor: null })).toEqual({ url: code, title: 'Script' })
    // With a space after the colon it would be read as a search when it's pressed.
    expect(droppedLink({ list: 'about:blank#blocked', plain: 'javascript: (()=>1)()', anchor: null })?.url).toBe('javascript:(()=>1)()')
    expect(droppedLink({ list: 'about:blank#blocked', plain: '', anchor: { url: 'javascript:%20go()', title: 'Go' } })?.url).toBe('javascript:go()')
  })

  it('skips comments in a list of addresses, and takes an address dragged as plain words', () => {
    expect(droppedLink({ list: '# a list\r\nhttps://a.dev/\r\nhttps://b.dev/', plain: '', anchor: null })).toEqual({ url: 'https://a.dev/', title: 'https://a.dev/' })
    expect(droppedLink({ list: '', plain: ' https://a.dev/ ', anchor: null })?.url).toBe('https://a.dev/')
  })

  it('leaves alone what isn’t a page or a script', () => {
    expect(droppedLink({ list: '', plain: 'just some words', anchor: null })).toBeNull()
    expect(droppedLink({ list: 'about:blank#blocked', plain: '', anchor: null })).toBeNull()
    expect(droppedLink({ list: 'mailto:a@b.dev', plain: 'mailto:a@b.dev', anchor: null })).toBeNull()
    expect(droppedLink({ list: 'sc://newtab/', plain: '', anchor: null })).toBeNull()
    expect(droppedLink({ list: '', plain: `javascript:${'x'.repeat(MAX_ADDRESS_CHARS)}`, anchor: null })).toBeNull()
  })

  it('is checked again in the main process', () => {
    expect(isBookmarkDrop({ kind: 'link', url: 'https://a.dev/', title: 'A' })).toBe(true)
    expect(isBookmarkDrop({ kind: 'link', url: 'data:text/html,x', title: 'A' })).toBe(false)
    expect(isBookmarkDrop({ kind: 'bookmark', id: 3 })).toBe(true)
    expect(isBookmarkDrop({ kind: 'bookmark', id: 'x' })).toBe(false)
    expect(isBookmarkDrop(null)).toBe(false)
    expect(isBookmarkPlace({ at: 'end', folder: null })).toBe(true)
    expect(isBookmarkPlace({ at: 'on', bookmark: 2 })).toBe(true)
    expect(isBookmarkPlace({ at: 'before', item: { kind: 'group', id: 1 } })).toBe(true)
    expect(isBookmarkPlace({ at: 'before' })).toBe(false)
    expect(isBookmarkPlace({ at: 'inside', folder: 1 })).toBe(false)
  })
})

describe('where a drop lands', () => {
  it('puts a bookmark on another’s middle, and beside it at its ends', () => {
    expect([0.1, 0.5, 0.9].map((along) => dropSpot('bookmark', 'bookmark', along))).toEqual(['before', 'on', 'after'])
    expect([0.1, 0.5, 0.9].map((along) => dropSpot('link', 'group', along))).toEqual(['before', 'on', 'after'])
  })

  it('never makes a folder of a link or a folder dropped on a bookmark', () => {
    expect([0.1, 0.45, 0.55, 0.9].map((along) => dropSpot('link', 'bookmark', along))).toEqual(['before', 'before', 'after', 'after'])
    expect(dropSpot('group', 'bookmark', 0.45)).toBe('before')
  })

  it('groups a tab on another’s middle and moves it past the far side', () => {
    expect([0.1, 0.5, 0.74, 0.8].map((along) => tabDragStep(true, 1, 2, along))).toEqual([null, 'group', 'group', 'move'])
    expect([0.9, 0.5, 0.26, 0.2].map((along) => tabDragStep(true, 2, 1, along))).toEqual([null, 'group', 'group', 'move'])
  })

  it('moves at the middle where there’s no group to make', () => {
    expect([0.4, 0.6].map((along) => tabDragStep(false, 1, 2, along))).toEqual([null, 'move'])
    expect([0.6, 0.4].map((along) => tabDragStep(false, 2, 1, along))).toEqual([null, 'move'])
  })

  it('knows which tabs can go together', () => {
    expect(canGroupTabs(tab(1), tab(2))).toBe(true)
    expect(canGroupTabs(tab(1), tab(1))).toBe(false)
    expect(canGroupTabs(undefined, tab(2))).toBe(false)
    expect(canGroupTabs(tab(1, { pinned: true }), tab(2))).toBe(false)
    expect(canGroupTabs(tab(1), tab(2, { pinned: true }))).toBe(false)
    expect(canGroupTabs(tab(1, { group: 'A' }), tab(2, { group: 'A' }))).toBe(false)
    expect(canGroupTabs(tab(1, { group: 'A' }), tab(2, { group: 'B' }))).toBe(true)
    expect(canGroupTabs(tab(1, { group: 'A' }), tab(2))).toBe(true)
  })
})
