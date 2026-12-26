import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ nativeTheme: { themeSource: 'system' } }))

import { SettingsStore } from './settings'
import { migrate } from './storage/database'
import { KeyValueRepo } from './storage/kv'

const store = () => {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  return new SettingsStore(new KeyValueRepo(db))
}

it('lets only the person’s answer add an app that opens without asking, and anything take one off', () => {
  const settings = store()
  const files = { id: 'dolphin.desktop', program: 'dolphin %u', name: 'Dolphin' }
  const shell = { id: 'konsole.desktop', program: 'konsole', name: 'Konsole' }
  settings.set({ appsAllowed: [files] })
  expect(settings.get().appsAllowed).toEqual([])
  settings.allowApp(files)
  settings.allowApp(files)
  expect(settings.get().appsAllowed).toEqual([files])
  // Nor swap one for another under the same name.
  settings.set({ appsAllowed: [files, shell, { ...files, program: 'sh -c x' }] })
  expect(settings.get().appsAllowed).toEqual([files])
  settings.set({ appsAllowed: [] })
  expect(settings.get().appsAllowed).toEqual([])
})
