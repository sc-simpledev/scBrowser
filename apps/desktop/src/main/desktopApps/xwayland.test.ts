import { describe, expect, it } from 'vitest'
import { onXWayland, runsFlatpak, xwaylandEnv, xwaylandLaunch } from './xwayland'

const SESSION = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0', XAUTHORITY: '/run/user/1000/xauth_abc', HOME: '/home/me', LANG: 'en_GB.UTF-8' }

describe('apps on Wayland', () => {
  it('runs them through XWayland only in a Wayland session with an X display', () => {
    expect(onXWayland(SESSION, 'linux')).toBe(true)
    expect(onXWayland({ ...SESSION, DISPLAY: undefined }, 'linux')).toBe(false)
    expect(onXWayland({ XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' }, 'linux')).toBe(false)
    expect(onXWayland(SESSION, 'darwin')).toBe(false)
  })

  it('tells every toolkit to use X11 and gives no Wayland display, keeping the rest', () => {
    const env = xwaylandEnv(SESSION)
    expect(env).toMatchObject({ GDK_BACKEND: 'x11', QT_QPA_PLATFORM: 'xcb', SDL_VIDEODRIVER: 'x11', CLUTTER_BACKEND: 'x11', MOZ_ENABLE_WAYLAND: '0', ELECTRON_OZONE_PLATFORM_HINT: 'x11', XDG_SESSION_TYPE: 'x11', DISABLE_WAYLAND: '1' })
    expect(env).not.toHaveProperty('WAYLAND_DISPLAY')
    expect(env).toMatchObject({ DISPLAY: ':0', XAUTHORITY: '/run/user/1000/xauth_abc', HOME: '/home/me', LANG: 'en_GB.UTF-8' })
    // The session's own settings are left as they were.
    expect(SESSION.WAYLAND_DISPLAY).toBe('wayland-0')
  })

  it('points a Flatpak at a Wayland display that isn’t there, so it gets its X11 fallback', () => {
    expect(xwaylandEnv(SESSION, true).WAYLAND_DISPLAY).toBe('scterra-no-wayland-0')
    expect(runsFlatpak(['/usr/bin/flatpak', 'run', '--branch=stable', 'org.gnome.Calculator'])).toBe(true)
    expect(runsFlatpak(['env', 'FOO=1', 'flatpak', 'run', 'org.x.App'])).toBe(true)
    expect(runsFlatpak(['flatpak', 'install', 'x'])).toBe(false)
    expect(runsFlatpak(['gnome-calculator'])).toBe(false)
  })

  it('starts an app from its own Exec line, never through D-Bus, with only its own arguments', () => {
    const calculator = { id: '/usr/share/applications/org.gnome.Calculator.desktop', name: 'Calculator', program: 'gnome-calculator', exec: 'gnome-calculator %U' }
    const command = xwaylandLaunch(calculator, SESSION)!
    expect(command.file).toBe('gnome-calculator')
    expect(command.args).toEqual([])
    expect(command.env.GDK_BACKEND).toBe('x11')
    expect(command.cwd).toBeUndefined()
    const game = xwaylandLaunch({ id: '/x/game.desktop', name: 'Game', program: './run', exec: './run --windowed', workDir: '/opt/game' }, SESSION)!
    expect(game).toMatchObject({ file: './run', args: ['--windowed'], cwd: '/opt/game' })
    // As Flatpak exports them, with its file-forwarding markers left around no files, as gio leaves them.
    const flatpak = xwaylandLaunch({ id: '/x/f.desktop', name: 'Calc', program: 'org.gnome.Calculator', exec: '/usr/bin/flatpak run --branch=stable --file-forwarding org.gnome.Calculator @@u %U @@' }, SESSION)!
    expect(flatpak.args).toEqual(['run', '--branch=stable', '--file-forwarding', 'org.gnome.Calculator', '@@u', '@@'])
    expect(flatpak.env.WAYLAND_DISPLAY).toBe('scterra-no-wayland-0')
    expect(xwaylandLaunch({ id: '/x/none.desktop', name: 'None', program: '' }, SESSION)).toBeNull()
  })
})
