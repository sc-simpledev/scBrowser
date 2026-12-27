import { expect, it } from 'vitest'
import { DEFAULT_NEW_TAB, isNewTabConfig, logoOn, MEDIA_FOLDS, moveNewTab, screensaverHasClock, type NewTabConfig, type NewTabWidgetId } from './newtab'
import { frontMedia, mediaTabs, PAUSED_SHOWN_MS, type MediaRow } from './tabs'

const withWidgets = (ids: NewTabWidgetId[], more: Partial<NewTabConfig> = {}): NewTabConfig => ({ ...DEFAULT_NEW_TAB, ...more, widgets: ids.map((id) => ({ id, size: 'full' })) })
const ids = (config: NewTabConfig) => config.widgets.map(({ id }) => id)

it('gives a new tab left as it came the logo in place of its clock', () => {
  expect(ids(DEFAULT_NEW_TAB)).toEqual(['logo', 'search', 'ai', 'media', 'shortcuts'])
  expect(ids(moveNewTab(withWidgets(['clock', 'search', 'ai', 'shortcuts'], { notes: 'Milk', background: 'color' })))).toEqual(ids(DEFAULT_NEW_TAB))
  expect(moveNewTab(withWidgets(['clock', 'search', 'ai', 'shortcuts'], { notes: 'Milk' })).notes).toBe('Milk')
  // Already there, or put away since.
  expect(moveNewTab(DEFAULT_NEW_TAB)).toBe(DEFAULT_NEW_TAB)
})

it('keeps a new tab someone changed, with Now playing under its boxes', () => {
  expect(ids(moveNewTab(withWidgets(['clock', 'search', 'ai'])))).toEqual(['clock', 'search', 'ai', 'media'])
  expect(ids(moveNewTab(withWidgets(['clock', 'search', 'ai', 'shortcuts'], { clock24: true })))).toEqual(['clock', 'search', 'ai', 'media', 'shortcuts'])
  expect(ids(moveNewTab(withWidgets(['search', 'notes', 'calendar'])))).toEqual(['search', 'media', 'notes', 'calendar'])
  expect(ids(moveNewTab(withWidgets([])))).toEqual(['media'])
})

it('keeps the time in the screensaver, which had none only without a clock on the page', () => {
  expect(screensaverHasClock(DEFAULT_NEW_TAB)).toBe(true)
  expect(screensaverHasClock(moveNewTab(withWidgets(['clock', 'search', 'ai', 'shortcuts'])))).toBe(true)
  expect(screensaverHasClock(moveNewTab(withWidgets(['search'])))).toBe(false)
  expect(screensaverHasClock(moveNewTab(withWidgets(['search'], { screensaverClock: true })))).toBe(true)
})

it('takes only the folds on offer', () => {
  for (const mediaFold of MEDIA_FOLDS) expect(isNewTabConfig({ mediaFold })).toBe(true)
  for (const mediaFold of [1, -1, 2.5, '3', 99]) expect(isNewTabConfig({ mediaFold })).toBe(false)
})

it('puts the logo in the colours that read, or on a panel over a middling one', () => {
  expect(['#ffffff', '#cfe8d5', '#000000', '#2f3b45', '#ee0000', '#00ee00', '#808080', '#d08030'].map(logoOn)).toEqual(['light', 'light', 'dark', 'dark', 'dark', 'light', 'dark', null])
})

it('lists what plays or was just paused, and picks one for the front', () => {
  const now = 1_000_000_000
  const tabs = [
    { id: 1, media: 'paused' as const, mediaAt: now - PAUSED_SHOWN_MS - 1 },
    { id: 2, media: 'paused' as const, mediaAt: now - 1000 },
    { id: 3, media: null },
    { id: 4, media: 'playing' as const, mediaAt: 5 }
  ]
  expect(mediaTabs(tabs, now).map(({ id }) => id)).toEqual([2, 4])
  const row = (id: number, playing: boolean, at: number): MediaRow => ({ id, title: '', url: '', icon: null, playing, muted: false, speed: 1, at })
  expect(frontMedia([row(1, false, 9), row(2, true, 1), row(3, true, 4)])?.id).toBe(3)
  expect(frontMedia([row(1, false, 9), row(2, false, 10)])?.id).toBe(2)
  expect(frontMedia([])).toBeNull()
})
