import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readdirSync, readFileSync } from 'node:fs'

/**
 * Starting another copy of scTerra (another profile, a private window, an installed site's
 * shortcut, a restart). castLabs' Electron, which plays Widevine, can't start with CHROME_DESKTOP
 * set, and Electron sets it in its own environment from `desktopName`, so copies started from here
 * leave it out. On Linux, packaged builds start through the `scterra` launcher (after-pack.cjs).
 */

/** The environment for another copy of scTerra: this one's, without CHROME_DESKTOP. */
export function selfEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const { CHROME_DESKTOP: _desktop, ...env } = process.env
  return { ...env, ...extra }
}

/** What to run for another copy: the AppImage, the Linux launcher beside the real program, or the program itself. */
export function selfLauncher(execPath = process.execPath, appImage = process.env.APPIMAGE, exists = existsSync): string {
  if (appImage) return appImage
  if (process.platform === 'linux' && execPath.endsWith('-bin') && exists(execPath.slice(0, -'-bin'.length))) return execPath.slice(0, -'-bin'.length)
  return execPath
}

/**
 * A restart (app.relaunch, which electron-updater calls as well) passes on the environment as it is at that
 * moment, not as the app exits, so CHROME_DESKTOP is out of it for the call. With it the new copy ended as it began.
 */
export function relaunchWithoutDesktopName(app: Pick<Restartable, 'relaunch'>): void {
  if (process.platform !== 'linux') return
  const relaunch = app.relaunch.bind(app)
  app.relaunch = (options) => {
    const { CHROME_DESKTOP: name } = process.env
    delete process.env.CHROME_DESKTOP
    try {
      relaunch(options)
    } finally {
      if (name !== undefined) process.env.CHROME_DESKTOP = name
    }
  }
}

/** O_CLOEXEC on Linux, which Node has no name for: a file that isn't passed on to what's started. */
const CLOSED_IN_CHILDREN = 0o2000000

/** Waits for a process to end (30 seconds at most), then becomes the program after it. */
const AFTER = 'n=0; while kill -0 "$1" 2>/dev/null && [ $n -lt 300 ]; do sleep 0.1; n=$((n+1)); done; shift; exec "$@"'

/** How an AppImage is started once `pid` has ended: a shell of the system's own, as the image is gone by then. */
export const startAfter = (pid: number, program: string, args: string[]): [string, string[]] => ['/bin/sh', ['-c', AFTER, 'sh', String(pid), program, ...args]]

/**
 * What a program started from here is given as its open files: nothing. Chromium leaves many of its own
 * open to whatever is started (sockets, its storage's locks, an AppImage's disk image, which then stays
 * mounted), so each of those is swapped for `nothing`, an open /dev/null.
 */
export function noHandles(nothing: number, self = '/proc/self'): ('ignore' | number)[] {
  const stdio: ('ignore' | number)[] = ['ignore', 'ignore', 'ignore']
  for (const fd of readdirSync(`${self}/fd`).map(Number)) {
    if (fd < 3 || fd === nothing) continue
    try {
      const flags = parseInt(/^flags:\s*(\d+)/m.exec(readFileSync(`${self}/fdinfo/${fd}`, 'utf8'))![1]!, 8)
      if (!(flags & CLOSED_IN_CHILDREN)) stdio[fd] = nothing
    } catch {
      // Closed since it was listed.
    }
  }
  return Array.from(stdio, (one) => one ?? 'ignore')
}

interface Restartable {
  relaunch(options?: { execPath?: string; args?: string[] }): void
  once(event: 'quit', listener: () => void): unknown
}

/**
 * Starts scTerra again as this copy closes, with the same arguments unless told otherwise.
 * An AppImage runs from a disk image that goes away with it, and Electron's own relaunch is a program
 * on that image, so nothing came back after a restart or an install.
 */
export function restartOnQuit(app: Restartable, { program, args = process.argv.slice(1) }: { program?: string; args?: string[] } = {}, appImage = process.env.APPIMAGE): void {
  if (process.platform !== 'linux' || !appImage) return app.relaunch(program ? { execPath: program, args } : { args })
  app.once('quit', () => {
    const { APPIMAGE: _image, APPDIR: _folder, ARGV0: _name, OWD: _from, ...env } = selfEnv()
    const nothing = openSync('/dev/null', 'r+')
    spawn(...startAfter(process.pid, program ?? appImage, args), { detached: true, stdio: noHandles(nothing), cwd: '/', env }).unref()
    closeSync(nothing)
  })
}
