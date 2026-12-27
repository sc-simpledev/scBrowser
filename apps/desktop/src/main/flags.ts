import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { BROWSER_FLAGS, switchFlag, TAB_LAYOUT_FLAGS, type Settings } from '@scbrowser/shared'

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
  writeFlags(switchFlag(readFlags(), id, enabled))
}

function writeFlags(flags: string[]): void {
  // Beside it first, so scTerra ending part way (many flags are followed by a restart) can't leave half a file, which reads as no flags.
  const partial = `${path()}.partial`
  writeFileSync(partial, JSON.stringify(flags))
  renameSync(partial, path())
}

/**
 * Site colours was a flag until 1.2.4 and is a setting now (Settings › Appearance). Whoever had it on
 * keeps what it did: the toolbar in the site's colour.
 */
export function moveSiteColours(settings: { get: () => Settings; set: (patch: Partial<Settings>) => void }): void {
  let saved: unknown
  try {
    saved = JSON.parse(readFileSync(path(), 'utf8'))
  } catch {
    return
  }
  if (!Array.isArray(saved) || !saved.includes('site-colours')) return
  if (settings.get().siteColours === 'off') settings.set({ siteColours: 'toolbar' })
  writeFlags(saved.filter((id) => id !== 'site-colours'))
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

const LAYOUT_BEFORE = 'flags:layout-before'

/**
 * The new sidebar and topbar need no restart: each puts tabs where it draws them as it's turned on, and
 * turned off, they go back to where they were, unless they've been moved since.
 */
export function layoutForFlag(id: string, on: boolean, settings: { get: () => Settings; set: (patch: Partial<Settings>) => void }, kv: { get: (key: string) => unknown; set: (key: string, value: unknown) => void }): void {
  const wants = Object.hasOwn(TAB_LAYOUT_FLAGS, id) ? TAB_LAYOUT_FLAGS[id]! : null
  if (!wants) return
  const { tabLayout } = settings.get()
  const before = kv.get(LAYOUT_BEFORE)
  if (on) {
    if (before !== 'horizontal' && before !== 'vertical') kv.set(LAYOUT_BEFORE, tabLayout)
    if (tabLayout !== wants) settings.set({ tabLayout: wants })
    return
  }
  kv.set(LAYOUT_BEFORE, null)
  if (tabLayout === wants && (before === 'horizontal' || before === 'vertical') && before !== wants) settings.set({ tabLayout: before })
}
