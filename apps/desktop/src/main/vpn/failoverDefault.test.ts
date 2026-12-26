import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ nativeTheme: { themeSource: 'system' } }))

import { DEFAULT_SETTINGS } from '@scbrowser/shared'
import { SettingsStore } from '../settings'
import { migrate } from '../storage/database'
import { KeyValueRepo } from '../storage/kv'

const freshKv = () => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return new KeyValueRepo(db)
}

describe('switching VPN servers on by default (1.1.6)', () => {
  it('starts a new profile with it on', () => {
    expect(DEFAULT_SETTINGS.vpnFailover).toBe(true)
    expect(new SettingsStore(freshKv()).get().vpnFailover).toBe(true)
  })

  it('moves a profile holding the old default over once, and keeps it after a restart', () => {
    const kv = freshKv()
    kv.set('settings', { ...DEFAULT_SETTINGS, vpnFailover: false })
    expect(new SettingsStore(kv).get().vpnFailover).toBe(true)
    expect(new SettingsStore(kv).get().vpnFailover).toBe(true)
  })

  it('leaves it off for someone who turned it off by hand, before or after the move', () => {
    const chose = freshKv()
    chose.set('settings', { ...DEFAULT_SETTINGS, vpnFailover: false })
    chose.set('settings:changed-at', { vpnFailover: 1 })
    expect(new SettingsStore(chose).get().vpnFailover).toBe(false)

    const later = freshKv()
    new SettingsStore(later).set({ vpnFailover: false })
    expect(new SettingsStore(later).get().vpnFailover).toBe(false)
  })
})
