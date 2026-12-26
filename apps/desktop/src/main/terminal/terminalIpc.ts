import { randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { app, type WebContents } from 'electron'
import { isTerminalSudo, runsThroughHelper, type InternalCommands, type TerminalSudoState } from '@scbrowser/shared'
import { HELPER_PATH, helperReady, setTerminalSudoLevel, terminalSudoLevel, turnOffTerminalSudo } from '../system/adminRights'
import { CoderTerminals, MAX_TERMINAL_PASTE } from '../ai/coderTerminal'
import { prepareTerminal, writeSudoMode } from './scTerminal'
import type { SettingsStore } from '../settings'
import type { TabManager } from '../tabs/TabManager'
import { xrayPath } from '../vpn/vpn'

type TerminalChannel = Extract<keyof InternalCommands, `terminal:${string}`>
export type TerminalHandlers = { [C in TerminalChannel]: (...args: unknown[]) => ReturnType<InternalCommands[C]> | Promise<Awaited<ReturnType<InternalCommands[C]>>> }

const text = (value: unknown, max = 8192): string => {
  if (typeof value !== 'string' || value.length > max) throw new Error('Expected a string')
  return value
}

const isFolder = (path: string) => {
  try {
    return isAbsolute(path) && statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** What scTerminal hands Terra Code to put in its box, kept a minute for the new tab to take. */
const seeds = new Map<string, string>()

export function putSeed(seed: string): string {
  const key = randomUUID()
  seeds.set(key, seed)
  setTimeout(() => seeds.delete(key), 60_000).unref?.()
  return key
}

export function takeSeed(key: string): string | null {
  const seed = seeds.get(key) ?? null
  seeds.delete(key)
  return seed
}

/**
 * Where scTerminal's sudo really stands. Root's file is what counts: a helper level shows only while
 * it's there, and one left behind when the setting says otherwise is taken away (that needs no password).
 */
export async function terminalSudoState(settings: SettingsStore): Promise<TerminalSudoState> {
  const chosen = settings.get().terminalSudo
  if (process.platform === 'win32') return { supported: false, adminRights: false, level: 'system', reason: 'Windows’ cmd has no sudo for scTerminal to look after.' }
  if (process.platform !== 'linux') {
    const level = runsThroughHelper(chosen) ? 'system' : chosen
    if (level !== chosen) settings.set({ terminalSudo: level })
    return { supported: true, adminRights: false, level }
  }
  // No helper on this computer: nothing to ask sudo about (which would note a refusal in the system log).
  const admin = existsSync(HELPER_PATH) && (await helperReady())
  const root = admin ? await terminalSudoLevel() : 'off'
  let level = chosen
  if (runsThroughHelper(chosen)) level = root === 'off' ? 'system' : root
  else if (root !== 'off') await turnOffTerminalSudo()
  if (level !== chosen) settings.set({ terminalSudo: level })
  return { supported: true, adminRights: admin, level }
}

let following = false

/**
 * Keeps the wrapper's file in step with the setting however it changes (Settings, the picker, a reset),
 * so shells already open follow at once. Leaving the helper's levels takes root's file away too, as
 * the helper would otherwise still run commands for anything that asked it.
 */
function followSetting(settings: SettingsStore): void {
  if (following) return
  following = true
  let last = settings.get().terminalSudo
  settings.subscribe((next) => {
    if (next.terminalSudo === last) return
    const was = last
    last = next.terminalSudo
    void writeSudoMode(join(app.getPath('userData'), 'terminal'), last).catch(() => undefined)
    if (runsThroughHelper(was) && !runsThroughHelper(last) && process.platform === 'linux' && existsSync(HELPER_PATH)) void turnOffTerminalSudo()
  })
}

export interface TerminalIpcServices {
  settings: SettingsStore
  tabs: TabManager
  /** The page calling, if it's sc://terminal. */
  terminalOnly: () => WebContents
}

/** scTerminal's channels: the shell for sc://terminal, and its sudo for it and Settings. */
export function terminalHandlers({ settings, tabs, terminalOnly }: TerminalIpcServices): TerminalHandlers {
  const terminals = new CoderTerminals()
  const terminalDir = () => join(app.getPath('userData'), 'terminal')
  followSetting(settings)

  return {
    'terminal:start': async (cols, rows, folder) => {
      const owner = terminalOnly()
      if (typeof cols !== 'number' || typeof rows !== 'number') throw new Error('Invalid size')
      const wanted = folder === null || folder === undefined ? null : text(folder, 4096)
      const start = wanted && isFolder(wanted) ? wanted : homedir()
      // Sees that the wrapper follows root's file, before the shell can use it.
      await terminalSudoState(settings)
      const { launch, token } = await prepareTerminal(app.getPath('userData'), settings.get().terminalSudo, 'cmd')
      const started = terminals.start(owner, start, cols, rows, launch)
      return { ...started, folder: start, token }
    },
    'terminal:write': (id, data) => terminals.write(terminalOnly(), text(id, 64), text(data, MAX_TERMINAL_PASTE)),
    'terminal:resize': (id, cols, rows) => {
      if (typeof cols !== 'number' || typeof rows !== 'number') throw new Error('Invalid size')
      terminals.resize(terminalOnly(), text(id, 64), cols, rows)
    },
    'terminal:stop': (id) => terminals.stop(text(id, 64), terminalOnly()),
    'terminal:folder': (id) => terminals.folder(terminalOnly(), text(id, 64)),
    'terminal:sudo-state': () => terminalSudoState(settings),
    'terminal:sudo-set': async (level, password) => {
      if (!isTerminalSudo(level)) throw new Error('Invalid level')
      if (runsThroughHelper(level)) {
        if (process.platform !== 'linux') return { ...(await terminalSudoState(settings)), reason: 'scTerra runs sudo for you only on Linux, through Remember admin rights.' }
        // The administrator's password is asked for here, as only root may say how scTerminal's sudo asks.
        const done = await setTerminalSudoLevel(xrayPath(process.resourcesPath, app.getAppPath(), app.isPackaged), level, typeof password === 'string' ? password.slice(0, 1000) : '')
        if (!done.ok) return { ...(await terminalSudoState(settings)), reason: done.reason }
      } else if (process.platform === 'linux' && existsSync(HELPER_PATH)) await turnOffTerminalSudo()
      settings.set({ terminalSudo: level })
      const state = await terminalSudoState(settings)
      // Shells already open read this on their next sudo.
      await writeSudoMode(terminalDir(), state.level).catch(() => undefined)
      return state
    },
    'terminal:open-code': (folder, seed) => {
      terminalOnly()
      const where = text(folder, 4096)
      if (!isFolder(where)) throw new Error('That folder isn’t there any more.')
      settings.set({ coderFolder: where })
      const said = seed === null || seed === undefined ? '' : text(seed, 40_000).trim()
      tabs.create(`sc://assistant/?mode=code${said ? `&seed=${putSeed(said)}` : ''}`, { afterId: tabs.active?.id })
    }
  }
}
