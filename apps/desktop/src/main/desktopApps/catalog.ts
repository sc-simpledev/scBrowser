import { spawn } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

/** An app installed on this computer, as the assistant can ask for it. */
export interface AppEntry {
  /** Its desktop file, Start menu id or bundle path: what opens it. */
  id: string
  name: string
  /** The program it runs, for the check against apps the assistant may never use. */
  program: string
  /** The window class it says its windows have (Linux), to find a window it opened in one already running. */
  wmClass?: string
  /** Its desktop file categories (Linux), as TerminalEmulator or Development, which can put it off limits. */
  categories?: string[]
  /** Its desktop file's Exec line (Linux), which scTerra runs itself on Wayland, so the app opens on XWayland. */
  exec?: string
  /** The folder its desktop file says to start it in (Linux), if any. */
  workDir?: string
}

/** Splits an Exec line into words, keeping quoted parts whole, as the desktop entry spec does. */
export function execWords(exec: string): string[] {
  const words: string[] = []
  let word = ''
  let quoted = false
  let any = false
  for (let index = 0; index < exec.length; index++) {
    const char = exec[index]!
    if (char === '\\' && quoted && index + 1 < exec.length) {
      word += exec[++index]
      continue
    }
    if (char === '"') {
      quoted = !quoted
      any = true
      continue
    }
    if (/\s/.test(char) && !quoted) {
      if (word || any) words.push(word)
      word = ''
      any = false
      continue
    }
    word += char
  }
  if (word || any) words.push(word)
  return words
}

/**
 * The program an Exec line really runs: past `env` and its settings, and for a Flatpak or Snap,
 * the app's own id. A shell given a line to run counts as the shell, so the app asks as a risky one.
 */
export function execProgram(exec: string): string {
  const words = execWords(exec).filter((word) => !/^%[a-zA-Z]$/.test(word))
  let at = 0
  if (basename(words[0] ?? '') === 'env') {
    at = 1
    while (at < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[at]!) || words[at]!.startsWith('-'))) at++
  }
  const program = words[at] ?? ''
  const name = basename(program)
  if (name === 'flatpak' && words[at + 1] === 'run') return words.slice(at + 2).find((word) => !word.startsWith('-')) ?? program
  if (name === 'snap' && words[at + 1] === 'run') return words[at + 2] ?? program
  return program
}

/** The `[Desktop Entry]` group of a desktop file, as an app, or null for one that isn't an app to show. */
export function parseDesktopEntry(id: string, text: string): AppEntry | null {
  const fields: Record<string, string> = {}
  let inEntry = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('[')) {
      inEntry = line === '[Desktop Entry]'
      continue
    }
    if (!inEntry || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    // The plain name, not a translation, so the assistant and the person mean the same app.
    if (!(key in fields)) fields[key] = line.slice(eq + 1).trim()
  }
  if (fields.Type !== 'Application' || !fields.Name || !fields.Exec) return null
  if (fields.NoDisplay === 'true' || fields.Hidden === 'true') return null
  // Apps that run in a terminal bring a terminal with them.
  const program = fields.Terminal === 'true' ? 'terminal' : execProgram(fields.Exec)
  const categories = (fields.Categories ?? '').split(';').map((category) => category.trim()).filter(Boolean).slice(0, 30)
  const workDir = fields.Path?.startsWith('/') ? fields.Path : ''
  return {
    id,
    name: fields.Name.slice(0, 120),
    program,
    ...(fields.StartupWMClass ? { wmClass: fields.StartupWMClass } : {}),
    ...(categories.length ? { categories } : {}),
    exec: fields.Exec,
    ...(workDir ? { workDir } : {})
  }
}

/** A desktop file string with its escapes undone: \s, \n, \t, \r and \\. */
const unescapeValue = (value: string) => value.replace(/\\([sntr\\])/g, (_match, char: string) => ({ s: ' ', n: '\n', t: '\t', r: '\r' })[char] ?? char)

/**
 * The program and arguments an Exec line runs when no files are given, as the desktop entry spec
 * says: the value's escapes undone, then split into words with quoting, then each field code
 * expanded. File and address codes (%f, %U …) and the icon (%i) come out, %c is the app's name, %k
 * its desktop file and %% a percent sign. Nothing is ever added from anywhere else, and no shell
 * reads it: a line that wants one names the shell as its program, so the app asks as a risky one.
 */
export function execArgv(exec: string, entry: { name: string; id: string }): string[] {
  const out: string[] = []
  for (const word of execWords(unescapeValue(exec))) {
    // A word that is only a code for files, addresses or the icon (or a deprecated one) goes whole.
    if (/^%[a-zA-Z]$/.test(word) && word !== '%c' && word !== '%k') continue
    out.push(word.replace(/%([a-zA-Z%])/g, (_match, code: string) => (code === '%' ? '%' : code === 'c' ? entry.name : code === 'k' ? entry.id : '')))
  }
  return out
}

const LINUX_DIRS = () => {
  const data = (process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean)
  const home = process.env.XDG_DATA_HOME || join(homedir(), '.local/share')
  return [...new Set([join(home, 'applications'), ...data.map((dir) => join(dir, 'applications')), '/var/lib/flatpak/exports/share/applications', join(homedir(), '.local/share/flatpak/exports/share/applications'), '/var/lib/snapd/desktop/applications'])]
}

async function linuxApps(): Promise<AppEntry[]> {
  const found = new Map<string, AppEntry>()
  for (const dir of LINUX_DIRS()) {
    const names = await readdir(dir).catch(() => [] as string[])
    for (const name of names) {
      // The first one found for an id wins, as the spec says: the person's own come first.
      if (!name.endsWith('.desktop') || found.has(name)) continue
      const text = await readFile(join(dir, name), 'utf8').catch(() => null)
      const entry = text && parseDesktopEntry(join(dir, name), text)
      if (entry) found.set(name, entry)
    }
  }
  return [...found.values()]
}

async function macApps(): Promise<AppEntry[]> {
  const dirs = ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', join(homedir(), 'Applications')]
  const found: AppEntry[] = []
  for (const dir of dirs) {
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      if (name.endsWith('.app')) found.push({ id: join(dir, name), name: name.slice(0, -4), program: join(dir, name) })
    }
  }
  return found
}

/** A Start menu app id as Get-StartApps gives it: a path, a known folder and path, or a packaged app's id. */
export const isStartAppId = (id: string) => id.length <= 400 && /^[\w .\-{}\\!:()&',+~[\]]+$/.test(id)

/**
 * Whether a running program (its path) is the one a Start menu id opens, for ids that aren't a path:
 * a packaged app's (`Microsoft.WindowsNotepad_8wekyb3d8bbwe!App`) names the folder Windows keeps it in,
 * and Office's (`Microsoft.Office.WINWORD.EXE.15`) the program.
 */
export function startAppRuns(id: string, program: string): boolean {
  const path = program.toLowerCase()
  const packaged = /^([\w.-]+)_([a-z0-9]{13})!/i.exec(id)
  if (packaged) {
    const folder = /\\windowsapps\\([^\\]+)\\/.exec(path)?.[1]
    return !!folder && folder.startsWith(`${packaged[1]!.toLowerCase()}_`) && folder.endsWith(`_${packaged[2]!.toLowerCase()}`)
  }
  const named = /(?:^|\.)([\w-]+\.exe)(?:\.\d+)?$/i.exec(id)?.[1]
  return !!named && path.split(/[\\/]/).at(-1) === named.toLowerCase()
}

/**
 * Opens a Start menu app by its id, as the Start menu does. Never with `windowsHide`: explorer has no
 * console to hide, and Windows hands that wish on to the first window it opens.
 */
export function openStartApp(id: string, start: typeof spawn = spawn): void {
  if (!isStartAppId(id)) throw new Error('That app id can’t be opened.')
  start('explorer.exe', [`shell:AppsFolder\\${id}`], { detached: true, stdio: 'ignore' }).unref()
}

/** Lists apps installed here. `startApps` gives Windows' Start menu apps, from PowerShell. */
export async function listApps(platform: NodeJS.Platform, startApps?: () => Promise<{ name: string; id: string }[]>): Promise<AppEntry[]> {
  if (platform === 'linux') return linuxApps()
  if (platform === 'darwin') return macApps()
  if (platform === 'win32' && startApps) return (await startApps()).filter((app) => isStartAppId(app.id)).map((app) => ({ id: app.id, name: app.name.slice(0, 120), program: app.id }))
  return []
}

/** A name's letters and numbers, in any language: an app is Калькулятор or 電卓 where that's the computer's. */
const simple = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}+]+/gu, ' ').trim()

/** The app the model means by a name: the same name, then one starting with it, then one containing it. */
export function findApp(apps: AppEntry[], wanted: string): AppEntry | null {
  const name = simple(wanted)
  if (!name) return null
  return (
    apps.find((app) => simple(app.name) === name) ??
    apps.find((app) => simple(app.name).startsWith(name)) ??
    apps.find((app) => simple(app.name).includes(name)) ??
    apps.find((app) => simple(basename(app.id).replace(/\.(desktop|app)$/, '')) === name) ??
    null
  )
}
