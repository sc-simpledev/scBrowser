import { describe, expect, it } from 'vitest'
import { X11Driver, type AppWindow } from './drivers'
import type { DeskWindow, X11Desk } from './x11Desktop'

/**
 * A stand-in display, as XWayland answers while a Wayland window is in front: no active window,
 * and X's keyboard focus on the window manager's 1 by 1 stand-in (a real one here, 300 by 200, to
 * show it would be taken). Activation fails, as when the window manager won't do it.
 */
function fakeDesk(calls: string[], activeAnswers = false): X11Desk {
  const describe = async (id: number): Promise<DeskWindow> => ({ title: `Window ${id}`, claimedPid: 4242, x: 10, y: 20, width: 300, height: 200, wmClass: 'mousepad Mousepad' })
  return {
    windowIds: async () => [2097153, 4194307],
    describe,
    activeWindow: async () => {
      calls.push('activeWindow')
      if (!activeAnswers) throw new Error('No window manager says which window is active.')
      return 0
    },
    inputFocus: async () => (calls.push('inputFocus'), 2097153),
    activate: async (id) => {
      calls.push(`activate ${id}`)
      throw new Error('The window manager can’t bring windows forward.')
    },
    raiseAndFocus: async (id) => void calls.push(`raiseAndFocus ${id}`),
    click: async (x, y, button, times, delay) => void calls.push(`click ${x} ${y} ${button} ${times} ${delay}`),
    type: async (text, delay) => void calls.push(`type ${text} ${delay}`),
    key: async (keysyms) => void calls.push(`key ${keysyms.map((keysym) => keysym.toString(16)).join(' ')}`),
    screenSize: async () => ({ width: 1920, height: 1080 }),
    ready: async () => null
  }
}

const window: AppWindow = { id: '4194307', title: 'Untitled 1 - Mousepad', pid: 8247, x: 320, y: 160, width: 640, height: 480, process: ['mousepad'] }

describe('the X11 driver', () => {
  it('on a bare X server, takes the keyboard focus for the window in front when there’s no window manager', async () => {
    const calls: string[] = []
    const active = await new X11Driver({ desk: fakeDesk(calls), env: {} }).active()
    expect(active).toMatchObject({ id: '2097153', title: 'Window 2097153', pid: 4242, wmClass: 'mousepad Mousepad' })
    expect(calls).toEqual(['activeWindow', 'inputFocus'])
  })

  it('on XWayland, takes no window as in front when the compositor names none, as when a Wayland window is', async () => {
    for (const answers of [false, true]) {
      const calls: string[] = []
      expect(await new X11Driver({ desk: fakeDesk(calls, answers), xwayland: true, env: {} }).active()).toBeNull()
      expect(calls).toEqual(['activeWindow'])
    }
  })

  it('on XWayland, only brings a window forward through the window manager', async () => {
    const calls: string[] = []
    await expect(new X11Driver({ desk: fakeDesk(calls), xwayland: true, env: {} }).focus(window)).rejects.toThrow()
    expect(calls).toEqual(['activate 4194307'])
    calls.length = 0
    await new X11Driver({ desk: fakeDesk(calls), env: {} }).focus(window)
    expect(calls).toEqual(['activate 4194307', 'raiseAndFocus 4194307'])
  })

  it('clicks, scrolls, types and presses keys as xdotool did, with nothing to install', async () => {
    const calls: string[] = []
    const driver = new X11Driver({ desk: fakeDesk(calls), env: {} })
    await driver.click(100.4, 200.6, 'left', false)
    await driver.click(5, 6, 'right', true)
    await driver.scroll(7, 8, 'down', 3)
    await driver.type('Hello')
    await driver.key('ctrl+shift+z')
    await expect(driver.key('ctrl+nothing')).rejects.toThrow()
    expect(calls).toEqual(['click 100.4 200.6 1 1 80', 'click 5 6 3 2 80', 'click 7 8 5 3 40', 'type Hello 12', 'key ffe3 ffe1 7a'])
    expect((await driver.windows()).map(({ id }) => id)).toEqual(['2097153', '4194307'])
    await expect(driver.focus({ ...window, id: '1; xdotool' })).rejects.toThrow('Not a window id.')
  })
})
