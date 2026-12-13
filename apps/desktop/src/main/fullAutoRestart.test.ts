import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ nativeTheme: { themeSource: 'system' } }))

import { SettingsStore } from './settings'
import { migrate } from './storage/database'
import { KeyValueRepo } from './storage/kv'

const freshKv = () => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return new KeyValueRepo(db)
}

describe('Full auto lasts until scTerra closes (1.1.7)', () => {
  it('stays on while open, and the next start is back on Auto, saved', () => {
    const kv = freshKv()
    const open = new SettingsStore(kv)
    open.set({ assistantPermission: 'full' })
    expect(open.get().assistantPermission).toBe('full')
    expect(new SettingsStore(kv).get().assistantPermission).toBe('auto')
    expect((kv.get('settings') as { assistantPermission: string }).assistantPermission).toBe('auto')
  })

  it('leaves every other mode as it was chosen', () => {
    for (const mode of ['plan', 'ask', 'edits', 'auto'] as const) {
      const kv = freshKv()
      new SettingsStore(kv).set({ assistantPermission: mode })
      expect(new SettingsStore(kv).get().assistantPermission).toBe(mode)
    }
  })
})
