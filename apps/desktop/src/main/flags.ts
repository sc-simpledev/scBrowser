import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { BROWSER_FLAGS } from '@scbrowser/shared'

export const FLAGS_FILE = 'flags.json'
const path = () => join(app.getPath('userData'), FLAGS_FILE)

/** Kept in a plain file because flags must apply before the database or app are ready. */
export function readFlags(): string[] {
  try {
    const saved = JSON.parse(readFileSync(path(), 'utf8')) as unknown
    return Array.isArray(saved) ? saved.filter((id) => BROWSER_FLAGS.some((flag) => flag.id === id)) : []
  } catch {
    return []
  }
}

export function setFlag(id: string, enabled: boolean): void {
  if (!BROWSER_FLAGS.some((flag) => flag.id === id)) throw new Error('Unknown flag')
  const others = readFlags().filter((flag) => flag !== id)
  // Beside it first, so scTerra ending part way (many flags are followed by a restart) can't leave half a file, which reads as no flags.
  const partial = `${path()}.partial`
  writeFileSync(partial, JSON.stringify(enabled ? [...others, id] : others))
  renameSync(partial, path())
}

/** What a new profile starts with: the aurora behind new tabs, so a first window isn't bare. */
export const NEW_PROFILE_FLAGS = ['aurora']

/**
 * A brand new profile (no database yet, no flags chosen) starts with `NEW_PROFILE_FLAGS`. Profiles
 * that already exist keep whatever they had, even with no flags file. Tests start plain unless asked.
 */
export function seedNewProfileFlags(): void {
  if (process.env.SCB_E2E && !process.env.SCB_E2E_NEW_PROFILE_FLAGS) return
  const data = app.getPath('userData')
  if (existsSync(join(data, 'browser.db')) || existsSync(path())) return
  try {
    mkdirSync(data, { recursive: true })
    writeFileSync(path(), JSON.stringify(NEW_PROFILE_FLAGS))
  } catch (error) {
    console.error('Could not write the first flags:', error)
  }
}

/** Must run before the app is ready. */
export function applyFlags(): void {
  const flags = readFlags()
  if (flags.includes('no-gpu')) app.disableHardwareAcceleration()
  if (flags.includes('no-smooth-scrolling')) app.commandLine.appendSwitch('disable-smooth-scrolling')
}
