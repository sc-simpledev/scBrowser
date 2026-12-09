import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { X11Driver, type AppWindow } from './drivers'

/**
 * A stand-in xdotool, as XWayland answers while a Wayland window is in front: no active window,
 * and X's keyboard focus on the window manager's 1 by 1 stand-in (a real one here, 300 by 200, to
 * show it would be taken). Activation fails, as when the window manager won't do it.
 */
const FAKE_XDOTOOL = `#!/bin/sh
echo "$@" >> "$SCB_FAKE_LOG"
case "$1" in
  getactivewindow) echo "xdo_get_active_window reported an error" >&2; exit 1 ;;
  getwindowfocus) echo 2097153 ;;
  getwindowname) echo "Window $2" ;;
  getwindowpid) echo 4242 ;;
  getwindowgeometry) printf 'WINDOW=%s\\nX=10\\nY=20\\nWIDTH=300\\nHEIGHT=200\\nSCREEN=0\\n' "$3" ;;
  windowactivate) exit 1 ;;
esac
exit 0
`

describe.skipIf(process.platform === 'win32')('the X11 driver on XWayland', () => {
  let folder = ''
  let log = ''
  let xdotool = ''
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'scterra-xdotool-'))
    log = join(folder, 'log')
    xdotool = join(folder, 'xdotool')
    await writeFile(xdotool, FAKE_XDOTOOL)
    await chmod(xdotool, 0o755)
    vi.stubEnv('SCB_FAKE_LOG', log)
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await rm(folder, { recursive: true, force: true })
  })

  const window: AppWindow = { id: '4194307', title: 'Untitled 1 - Mousepad', pid: 8247, x: 320, y: 160, width: 640, height: 480, process: ['mousepad'] }
  const calls = async () => (await readFile(log, 'utf8').catch(() => '')).trim().split('\n')

  it('on a bare X server, takes the keyboard focus for the window in front when there’s no window manager', async () => {
    const driver = new X11Driver(xdotool, { env: {} })
    expect((await driver.active())?.id).toBe('2097153')
  })

  it('on XWayland, takes no window as in front when the compositor names none, as when a Wayland window is', async () => {
    const driver = new X11Driver(xdotool, { xwayland: true, env: {} })
    expect(await driver.active()).toBeNull()
    expect(await calls()).toEqual(['getactivewindow'])
  })

  it('on XWayland, only brings a window forward through the window manager', async () => {
    await expect(new X11Driver(xdotool, { xwayland: true, env: {} }).focus(window)).rejects.toThrow()
    expect(await calls()).toEqual(['windowactivate --sync 4194307'])
    await writeFile(log, '')
    await new X11Driver(xdotool, { env: {} }).focus(window)
    expect(await calls()).toEqual(['windowactivate --sync 4194307', 'windowraise 4194307', 'windowfocus --sync 4194307'])
  })
})
