import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ nativeTheme: { themeSource: 'system' }, Menu: {}, screen: {}, BaseWindow: class {}, WebContentsView: class {}, webContents: {} }))

import { DEFAULT_SETTINGS } from '@scbrowser/shared'
import { SettingsStore } from '../settings'
import { migrate } from '../storage/database'
import { KeyValueRepo } from '../storage/kv'
import { literal, menuLabel } from '../themedMenus'

const freshKv = () => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return new KeyValueRepo(db)
}

describe('apps on by default (after 1.1.2)', () => {
  it('starts a new profile with apps on', () => {
    expect(DEFAULT_SETTINGS.appControl).toBe(true)
    expect(new SettingsStore(freshKv()).get().appControl).toBe(true)
  })

  it('moves a profile holding the old default over, once, and leaves one turned off by hand off', () => {
    const kv = freshKv()
    kv.set('settings', { ...DEFAULT_SETTINGS, appControl: false })
    expect(new SettingsStore(kv).get().appControl).toBe(true)

    const chose = freshKv()
    chose.set('settings', { ...DEFAULT_SETTINGS, appControl: false })
    chose.set('settings:changed-at', { appControl: 1 })
    expect(new SettingsStore(chose).get().appControl).toBe(false)

    // Turned off after the move, it stays off from then on.
    const store = new SettingsStore(kv)
    store.set({ appControl: false })
    expect(new SettingsStore(kv).get().appControl).toBe(false)
  })

  it('keeps the move after a restart, and brings back apps a 1.1.3 start lost (bug scan after 1.1.3)', () => {
    const kv = freshKv()
    kv.set('settings', { ...DEFAULT_SETTINGS, appControl: false })
    expect(new SettingsStore(kv).get().appControl).toBe(true)
    // The next start reads what was saved.
    expect(new SettingsStore(kv).get().appControl).toBe(true)

    // 1.1.3 marked its move done but kept it only in memory, so this profile reads apps off again.
    const lost = freshKv()
    lost.set('settings', { ...DEFAULT_SETTINGS, appControl: false })
    lost.set('settings:apps-default-applied', true)
    expect(new SettingsStore(lost).get().appControl).toBe(true)
    expect(new SettingsStore(lost).get().appControl).toBe(true)

    // Turned off by hand, then or since, it stays off.
    const chose = freshKv()
    chose.set('settings', { ...DEFAULT_SETTINGS, appControl: false })
    chose.set('settings:apps-default-applied', true)
    chose.set('settings:changed-at', { appControl: 1 })
    expect(new SettingsStore(chose).get().appControl).toBe(false)
  })

  it('saves the older moves too, so tabs down the side and teal last past a restart', () => {
    const kv = freshKv()
    kv.set('settings', { ...DEFAULT_SETTINGS, tabLayout: 'horizontal', accent: 'ember' })
    new SettingsStore(kv)
    const again = new SettingsStore(kv).get()
    expect(again.tabLayout).toBe('vertical')
    expect(again.accent).toBe('teal')
  })

  it('never lets anything but the warning turn apps back on', () => {
    const store = new SettingsStore(freshKv())
    store.set({ appControl: false })
    store.set({ appControl: true })
    expect(store.get().appControl).toBe(false)
    store.allowApps()
    expect(store.get().appControl).toBe(true)
  })
})

describe('names in menus (bug scan after 1.1.2)', () => {
  it('keep their ampersands on Windows and Linux', () => {
    if (process.platform === 'darwin') return
    for (const name of ['Q&A', 'R&&D', 'Tom & Jerry', '&']) expect(menuLabel(literal(name))).toBe(name)
  })
})
