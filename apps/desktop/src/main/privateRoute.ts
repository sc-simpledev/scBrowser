import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { PrivateVpn, VpnSummary } from '@scbrowser/shared'

/**
 * A private window is another copy of the app, so the VPN in the main window's process is out of its
 * reach. The main one writes which way its pages go to a file only this account can read, and private
 * windows follow it: a port on this computer, or a proxy's address, never the VPN's own link.
 */
const PREFIX = 'scterra-route-'
const FILE = 'route.json'
/** How often a private window looks, beside being told: a watch can miss a change, and says nothing when the other process dies. */
const LOOK_MS = 1000
/** Points at a port nothing listens on, so pages fail rather than go out directly. */
export const HOLD_RULE = 'socks5://127.0.0.1:9'

interface Route {
  /** The main window's process. With it gone, so is whatever its rules point at. */
  pid: number
  rules: string | null
  vpn: Pick<VpnSummary, 'available' | 'enabled' | 'connecting' | 'name' | 'error'>
}

const running = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // Another account's is there all the same.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The main window's side. Nothing is written until a private window has been opened. */
export class RouteWriter {
  private folder: string | null = null
  private last = ''

  constructor(private readonly now: () => Omit<Route, 'pid'>) {}

  /** The file, for a private window about to open. */
  path(): string {
    this.folder ??= mkdtempSync(join(tmpdir(), PREFIX))
    this.publish()
    return join(this.folder, FILE)
  }

  /** Called whenever the VPN's route or state may have changed. */
  publish(): void {
    if (!this.folder) return
    const text = JSON.stringify({ pid: process.pid, ...this.now() } satisfies Route)
    if (text === this.last) return
    const path = join(this.folder, FILE)
    try {
      // Moved into place, so nobody reads half of it.
      writeFileSync(`${path}.partial`, text, { mode: 0o600 })
      renameSync(`${path}.partial`, path)
      this.last = text
    } catch (error) {
      // Private windows then find it gone, or keep to a port that has closed. Neither goes round the VPN.
      console.error('Could not tell private windows about the VPN:', error)
    }
  }

  /** With the file gone, private windows know the main window has. */
  dispose(): void {
    if (this.folder) rmSync(this.folder, { recursive: true, force: true })
    this.folder = null
  }
}

const isRoute = (value: unknown): value is Route => {
  const route = value as Route | null
  return typeof route === 'object' && route !== null && Number.isInteger(route.pid) && (route.rules === null || typeof route.rules === 'string') && typeof route.vpn === 'object' && route.vpn !== null
}

/** A private window's side. */
export class RouteReader {
  private route: Route | null
  private lost = false
  private left = false
  private watcher: FSWatcher | null = null
  private readonly timer: ReturnType<typeof setInterval> | undefined

  constructor(
    readonly path: string | null,
    private readonly onChange: () => void
  ) {
    this.route = this.read()
    if (!path) return
    // Told of a VPN that can't be read any more, it's safest to take it that there was one.
    if (!this.route) this.lost = true
    this.timer = setInterval(() => this.look(), LOOK_MS)
    this.timer.unref?.()
    try {
      this.watcher = watch(dirname(path), () => this.look())
      this.watcher.on('error', () => undefined)
      this.watcher.unref()
    } catch {
      // Looking each second does as well.
    }
  }

  private read(): Route | null {
    if (!this.path) return null
    try {
      const route = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
      return isRoute(route) && running(route.pid) ? route : null
    } catch {
      return null
    }
  }

  private look(): void {
    if (this.left || this.lost) return
    const route = this.read()
    if (route && JSON.stringify(route) === JSON.stringify(this.route)) return
    if (route) this.route = route
    else this.lost = true
    this.onChange()
  }

  /** How this window's pages go out: as the main window's do, or nowhere once that has gone with its VPN on. */
  rules(): string | null {
    if (this.left) return null
    if (this.lost) return !this.route || this.route.rules ? HOLD_RULE : null
    return this.route?.rules ?? null
  }

  /** For the toolbar, the new tab and sc://vpn to say. Null when there's no VPN to speak of. */
  vpn(): PrivateVpn | null {
    if (this.left || !this.path) return null
    if (this.lost) return this.rules() ? { state: 'lost', name: this.route?.vpn.name ?? null, error: null } : null
    const { vpn, rules } = this.route!
    if (!vpn.available && !rules) return null
    return { state: rules ? 'on' : vpn.connecting ? 'connecting' : 'off', name: vpn.name, error: vpn.error }
  }

  /** The person's own choice to carry on without it, once the main window has gone. */
  leave(): void {
    this.left = true
    this.dispose()
    this.onChange()
  }

  dispose(): void {
    clearInterval(this.timer)
    this.watcher?.close()
    this.watcher = null
  }
}

/** Clears what a crash left behind. */
export function sweepRoutes(): void {
  for (const name of readdirSync(tmpdir()).filter((entry) => entry.startsWith(PREFIX))) {
    const folder = join(tmpdir(), name)
    try {
      const route = JSON.parse(readFileSync(join(folder, FILE), 'utf8')) as Route
      if (!running(route.pid)) rmSync(folder, { recursive: true, force: true })
    } catch {
      // Being written just now, or another account's.
    }
  }
}

/** Whether a path a private window was handed is one of these, and not some other file. */
export const isRoutePath = (path: unknown): path is string => typeof path === 'string' && basename(path) === FILE && dirname(dirname(path)) === tmpdir() && basename(dirname(path)).startsWith(PREFIX)
