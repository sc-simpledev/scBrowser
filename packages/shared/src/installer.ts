import type { Bridge } from './ipc'

/**
 * The Linux install window (main/installer.ts): the first time scTerra runs from an AppImage that
 * isn't installed, it offers to move it to ~/Applications and add it to the apps menu.
 */

export interface InstallerInfo {
  version: string
  /** Where the AppImage will live, with the home folder written as ~. */
  target: string
  /** Where it runs from now, written the same way. Equal to `target` when it's already there. */
  from: string
  dark: boolean
}

export type InstallerStep = 'move' | 'icons' | 'menu' | 'done'

export interface InstallerProgress {
  step: InstallerStep
  /** 0 to 1 across the whole install. */
  progress: number
  /** Set when the install stopped, in words for the person. */
  error?: string
}

export interface InstallerCommands {
  'installer:info': () => InstallerInfo
  'installer:install': () => void
  /** Not now: remembered, so it doesn't ask again. */
  'installer:skip': () => void
}

export interface InstallerEvents {
  'installer:progress': InstallerProgress
}

export const INSTALLER_COMMAND_CHANNELS = ['installer:info', 'installer:install', 'installer:skip'] as const
export const INSTALLER_EVENT_CHANNELS = ['installer:progress'] as const

export type InstallerBridge = Bridge<InstallerCommands, InstallerEvents>

/** The home folder as ~, as people read paths. */
export function homeRelative(path: string, home: string): string {
  if (!home || home === '/') return path
  const base = home.endsWith('/') ? home.slice(0, -1) : home
  return path === base ? '~' : path.startsWith(`${base}/`) ? `~${path.slice(base.length)}` : path
}

/**
 * One argument of a desktop entry's Exec line, quoted as the Desktop Entry spec asks: inside double
 * quotes, `"`, `` ` ``, `$` and `\` take a backslash, and then the string escapes double every
 * backslash again. `%` is the field-code mark, so a literal one is written twice.
 */
export function desktopExecArg(arg: string): string {
  const quoted = arg.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')
  return `"${quoted.replace(/\\/g, '\\\\')}"`
}

/** The apps-menu entry for an installed AppImage, named like the .deb's so the taskbar matches it. */
export function desktopEntry(appImage: string, version: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=scTerra',
    'GenericName=Web Browser',
    'Comment=Browse the World',
    `Exec=${desktopExecArg(appImage)} %U`,
    'Icon=scterra',
    'Terminal=false',
    'StartupWMClass=scTerra',
    'Categories=Network;WebBrowser;',
    'MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;',
    `X-AppImage-Version=${version.replace(/[^\w.+-]/g, '')}`,
    ''
  ].join('\n')
}
