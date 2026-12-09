import { basename } from 'node:path'
import { waylandSession } from '@scbrowser/shared'
import { execArgv, type AppEntry } from './catalog'

/**
 * Apps on Wayland. Wayland gives no app a way to see or drive another app's windows, but nearly
 * every Wayland session also runs XWayland, an X server whose windows the compositor shows like
 * any other. An app started with every toolkit told to use X11 opens there, where the X11 driver
 * can list its windows (and the process behind each), picture them and send them input. The
 * compositor is XWayland's window manager too, and says which X window is in front: when a Wayland
 * window is, X has no active window at all, so nothing is sent.
 */

/** Whether apps here run through XWayland: a Wayland session with an X display alongside it. */
export const onXWayland = (env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) => platform === 'linux' && waylandSession(env) && !!env.DISPLAY

/** What makes each toolkit open its windows on X11 rather than Wayland. */
const X11_TOOLKITS: Record<string, string> = {
  // GTK 3 and 4
  GDK_BACKEND: 'x11',
  // Qt 5 and 6, and so KDE's apps
  QT_QPA_PLATFORM: 'xcb',
  SDL_VIDEODRIVER: 'x11',
  CLUTTER_BACKEND: 'x11',
  MOZ_ENABLE_WAYLAND: '0',
  // Electron before 38; later ones, like Chromium, go by the session type below.
  ELECTRON_OZONE_PLATFORM_HINT: 'x11',
  XDG_SESSION_TYPE: 'x11',
  // Snap's desktop launchers would otherwise switch GTK and Qt back to Wayland.
  DISABLE_WAYLAND: '1'
}

/**
 * A Wayland display name with no socket behind it. Flatpak looks for wayland-0 when WAYLAND_DISPLAY
 * isn't set, and an app that can use either is then given Wayland and no X11 at all; with this, it
 * gets its X11 fallback.
 */
const NO_WAYLAND = 'scterra-no-wayland-0'

/** The environment an app starts with on Wayland, so it opens on XWayland. */
export function xwaylandEnv(env: NodeJS.ProcessEnv, flatpak = false): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, ...X11_TOOLKITS }
  delete out.WAYLAND_DISPLAY
  if (flatpak) out.WAYLAND_DISPLAY = NO_WAYLAND
  return out
}

/** Whether a command runs an app with `flatpak run`, past any `env` and its settings. */
export function runsFlatpak(argv: string[]): boolean {
  let at = 0
  if (basename(argv[0] ?? '') === 'env') {
    at = 1
    while (at < argv.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[at]!) || argv[at]!.startsWith('-'))) at++
  }
  return basename(argv[at] ?? '') === 'flatpak' && argv[at + 1] === 'run'
}

/** A program to start, as spawn takes it. */
export interface LaunchCommand {
  file: string
  args: string[]
  env: NodeJS.ProcessEnv
  cwd?: string
}

/**
 * How to start an app on XWayland: its desktop file's own Exec line with no files, run by scTerra
 * with the settings above. gio can't be used for this, as it hands an app that is D-Bus activatable
 * to the session bus, which starts it with the session's environment, as a Wayland window. Null for
 * an app with no Exec line.
 */
export function xwaylandLaunch(app: AppEntry, env: NodeJS.ProcessEnv): LaunchCommand | null {
  const argv = app.exec ? execArgv(app.exec, app) : []
  if (!argv[0]) return null
  return { file: argv[0], args: argv.slice(1), env: xwaylandEnv(env, runsFlatpak(argv)), ...(app.workDir ? { cwd: app.workDir } : {}) }
}
