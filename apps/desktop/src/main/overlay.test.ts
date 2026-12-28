import { beforeEach, describe, expect, it, vi } from 'vitest'

type Listener = (...args: unknown[]) => unknown

/** Just enough of Electron for the overlay: its view, its page, and the IPC it answers. */
const electron = vi.hoisted(() => {
  const handlers = new Map<string, Listener>()
  /** What happened to every page, in order, as `focus:<name>` and `send:<name>:<channel>`. */
  const log: string[] = []
  class FakeContents {
    name = 'page'
    destroyed = false
    focused = false
    sent: { channel: string; payload: unknown }[] = []
    private listeners = new Map<string, Listener[]>()
    on(event: string, listener: Listener) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
      return this
    }
    emit(event: string, ...args: unknown[]) {
      for (const listener of this.listeners.get(event) ?? []) listener(...args)
    }
    setWindowOpenHandler() {}
    loadFile() {
      return Promise.resolve()
    }
    loadURL() {
      return Promise.resolve()
    }
    focus() {
      log.push(`focus:${this.name}`)
    }
    reload() {}
    send(channel: string, payload: unknown) {
      log.push(`send:${this.name}:${channel}`)
      this.sent.push({ channel, payload })
    }
    isFocused() {
      return this.focused
    }
    isDestroyed() {
      return this.destroyed
    }
    close() {
      this.destroyed = true
    }
  }
  class WebContentsView {
    readonly webContents = new FakeContents()
    bounds = { x: 0, y: 0, width: 0, height: 0 }
    visible = true
    setBackgroundColor() {}
    setVisible(visible: boolean) {
      this.visible = visible
    }
    setBounds(bounds: { x: number; y: number; width: number; height: number }) {
      this.bounds = bounds
    }
    getBounds() {
      return this.bounds
    }
  }
  return { handlers, log, FakeContents, WebContentsView }
})

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, listener: Listener) => electron.handlers.set(channel, listener) },
  WebContentsView: electron.WebContentsView,
  BaseWindow: class {},
  Menu: class {},
  screen: {},
  webContents: {}
}))

const { Overlay } = await import('./overlay')
const { menuOpenIn } = await import('./themedMenus')

type View = InstanceType<typeof electron.WebContentsView>

/** A window that, like Electron's, throws when asked anything once it has closed. */
function makeWindow() {
  const stack: unknown[] = []
  const state = { closed: false }
  const alive = () => {
    if (state.closed) throw new Error('Object has been destroyed')
  }
  const chromeUi = new electron.FakeContents()
  chromeUi.name = 'chrome'
  const window = {
    webContents: chromeUi,
    contentView: {
      addChildView: (view: unknown) => {
        alive()
        stack.splice(stack.indexOf(view) >>> 0, stack.includes(view) ? 1 : 0)
        stack.push(view)
      }
    },
    isDestroyed: () => state.closed,
    getContentBounds: () => (alive(), { x: 0, y: 0, width: 1000, height: 700 }),
    on: () => window,
    off: () => window
  }
  return { window, stack, state, chromeUi }
}

const quiet = new Proxy({}, { get: () => () => null })

function makeOverlay(hooks: object = quiet) {
  const made = makeWindow()
  const overlay = new Overlay(made.window as never, () => undefined, () => undefined, hooks as never)
  const view = overlay.view as unknown as View
  const contents = view.webContents
  contents.name = 'overlay'
  /** What the overlay's page would send back, as the overlay's own page. */
  const ask = (channel: string, ...args: unknown[]) => electron.handlers.get(channel)!({ sender: contents }, ...args)
  const lastState = () => [...contents.sent].reverse().find((message) => message.channel === 'overlay:state')?.payload as { state: Record<string, unknown> }
  return { ...made, overlay, view, contents, ask, lastState }
}

const ROWS = [{ id: 0, kind: 'item' as const, label: 'Copy', enabled: true }]

// The handlers stay from one test to the next: each channel is answered once, by whichever overlay asks (ipcRouter.ts).
beforeEach(() => {
  electron.log.length = 0
})

describe('menus drawn in the overlay', () => {
  it('answers a pick from its page, once', () => {
    const { overlay, ask } = makeOverlay()
    const onPick = vi.fn()
    overlay.openMenu({ x: 10, y: 10, rows: ROWS }, onPick)
    const key = (overlay as unknown as { menu: { key: number } }).menu.key
    ask('overlay:menu-pick', key, 0)
    ask('overlay:menu-pick', key, 0)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith(0)
  })

  it('closes with no pick when its page dies, rather than leaving a blank sheet over the window that nothing answers', () => {
    const { overlay, view, contents } = makeOverlay()
    const onPick = vi.fn()
    overlay.openMenu({ x: 10, y: 10, rows: ROWS }, onPick)
    expect(view.visible).toBe(true)
    expect(view.bounds).toMatchObject({ width: 1000, height: 700 })
    contents.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(onPick).toHaveBeenCalledWith(null)
    expect(overlay.menuOpen).toBe(false)
    expect(view.visible).toBe(false)
  })

  it('tells a page that has just loaded what is open, as it starts out empty', () => {
    const { overlay, contents, lastState } = makeOverlay()
    overlay.showToast('Saved', 10, 10)
    contents.sent.length = 0
    contents.emit('did-finish-load')
    expect(lastState()?.state.toast).toMatchObject({ text: 'Saved' })
  })

  it('goes over an extension’s popup and a link preview while open, and gives them back their place after', () => {
    const { overlay, view, stack } = makeOverlay()
    const popup = new electron.WebContentsView()
    const preview = new electron.WebContentsView()
    overlay.setExtensionFrame({ x: 600, y: 50, width: 300, height: 400 }, popup as never)
    overlay.setLinkPreview({ backdrop: { x: 0, y: 80, width: 1000, height: 620 }, card: { x: 40, y: 120, width: 900, height: 540 }, title: '', url: 'https://a.example/', loading: false }, preview as never)
    expect(stack.at(-1)).toBe(preview)
    overlay.openMenu({ x: 700, y: 200, rows: ROWS }, () => undefined)
    expect(stack.at(-1)).toBe(view)
    // A tab opening meanwhile re-stacks the views; the menu stays on top.
    overlay.raise()
    expect(stack.at(-1)).toBe(view)
    overlay.closeMenu()
    expect(stack.slice(-3)).toEqual([view, popup, preview])
  })

  it('tells the browser’s controls a menu has the keys before taking them, and when it lets them go', () => {
    const { overlay, chromeUi } = makeOverlay()
    electron.log.length = 0
    overlay.openMenu({ x: 10, y: 10, rows: ROWS }, () => undefined)
    expect(electron.log.filter((entry) => entry.includes('chrome') || entry.startsWith('focus'))).toEqual(['send:chrome:ui:menu-open', 'focus:overlay'])
    expect(chromeUi.sent.at(-1)).toEqual({ channel: 'ui:menu-open', payload: true })
    overlay.closeMenu()
    expect(chromeUi.sent.at(-1)).toEqual({ channel: 'ui:menu-open', payload: false })
  })

  it('says when a menu is open in its window, for views that close when they lose focus', () => {
    const { overlay, window } = makeOverlay()
    expect(menuOpenIn(window as never)).toBe(false)
    overlay.openMenu({ x: 10, y: 10, rows: ROWS }, () => undefined)
    expect(menuOpenIn(window as never)).toBe(true)
    overlay.closeMenu()
    expect(menuOpenIn(window as never)).toBe(false)
  })

  it('closes an open menu when the window has gone without asking the window anything', () => {
    const { overlay, state, window } = makeOverlay()
    const onPick = vi.fn()
    overlay.showToast('Closed a tab', 10, 10)
    overlay.openMenu({ x: 10, y: 10, rows: ROWS }, onPick)
    state.closed = true
    expect(() => overlay.destroy()).not.toThrow()
    expect(onPick).toHaveBeenCalledWith(null)
    expect(menuOpenIn(window as never)).toBe(false)
  })

  it('takes back a link preview as the window goes, whatever else is drawn', () => {
    const { overlay, state } = makeOverlay()
    overlay.showToast('Link copied', 10, 10)
    state.closed = true
    expect(() => overlay.setLinkPreview(null, null)).not.toThrow()
  })
})

describe('the keys, once a list hanging from the toolbar closes', () => {
  const list = { rows: [], height: 186, x: 10, y: 50 }
  function open(from: 'keyboard' | 'mouse') {
    const onPopupClosed = vi.fn()
    const made = makeOverlay({ onPopupClosed })
    made.chromeUi.focused = true
    if (from === 'mouse') made.chromeUi.emit('input-event', {}, { type: 'mouseDown', x: 12, y: 30 })
    made.overlay.openExtensionsPopup(list)
    electron.log.length = 0
    return { ...made, onPopupClosed }
  }
  const focuses = () => electron.log.filter((entry) => entry.startsWith('focus'))

  it('go back to the button it was opened from with Enter', () => {
    const { ask, onPopupClosed } = open('keyboard')
    ask('overlay:extensions-close', true)
    expect(focuses()).toEqual(['focus:chrome'])
    expect(onPopupClosed).not.toHaveBeenCalled()
  })

  it('go to the page when it was opened with the mouse', () => {
    const { ask, onPopupClosed } = open('mouse')
    ask('overlay:extensions-close', true)
    expect(focuses()).toEqual([])
    expect(onPopupClosed).toHaveBeenCalledTimes(1)
  })

  it('stay where they are when it closed by losing them', () => {
    const { ask, onPopupClosed } = open('keyboard')
    ask('overlay:extensions-close', false)
    expect(focuses()).toEqual([])
    expect(onPopupClosed).not.toHaveBeenCalled()
  })
})

describe('the keys, round the other popups (1.3.0)', () => {
  const focuses = () => electron.log.filter((entry) => entry.startsWith('focus'))
  const editor = { id: 1, title: 'A page', url: 'https://a.example/', groupId: null, groups: [], x: 10, y: 50 }
  const popups = [
    ['the bookmark editor', 'overlay:bookmark-close', (overlay: InstanceType<typeof Overlay>) => overlay.openBookmarkEditor(editor as never)],
    ['tab search', 'overlay:tab-search-close', (overlay: InstanceType<typeof Overlay>) => overlay.toggleTabSearch([])],
    ['Ctrl K', 'overlay:palette-close', (overlay: InstanceType<typeof Overlay>) => overlay.togglePalette()]
  ] as const
  function open(show: (overlay: InstanceType<typeof Overlay>) => void, keyboard: boolean) {
    const onPopupClosed = vi.fn()
    const made = makeOverlay({ onPopupClosed })
    made.chromeUi.focused = keyboard
    show(made.overlay)
    electron.log.length = 0
    return { ...made, onPopupClosed }
  }

  it.each(popups)('Escape in %s gives them back to its button, or to the page when they were there', (_name, channel, show) => {
    const button = open(show, true)
    button.ask(channel, true)
    expect(focuses()).toEqual(['focus:chrome'])
    expect(button.onPopupClosed).not.toHaveBeenCalled()
    const page = open(show, false)
    page.ask(channel, true)
    expect(focuses()).toEqual([])
    expect(page.onPopupClosed).toHaveBeenCalledTimes(1)
  })

  it.each(popups.slice(1))('%s closed by a press somewhere else leaves them there', (_name, channel, show) => {
    const { ask, onPopupClosed } = open(show, true)
    ask(channel, false)
    expect(focuses()).toEqual([])
    expect(onPopupClosed).not.toHaveBeenCalled()
  })

  it('an answered question gives them to the page, rather than keeping them out of sight', () => {
    const onPopupClosed = vi.fn()
    const { ask } = makeOverlay({ onPopupClosed, onPasswordAnswer: () => undefined })
    ask('overlay:permission', 1, true)
    expect(onPopupClosed).toHaveBeenCalledTimes(1)
    ask('overlay:password-answer', 'save')
    expect(onPopupClosed).toHaveBeenCalledTimes(2)
  })

  it('F6 reaches a question over the page', () => {
    const { overlay } = makeOverlay()
    expect(overlay.focusQuestion()).toBe(false)
    overlay.setPermission({ requestId: 1, origin: 'https://a.example', permission: 'geolocation' } as never)
    expect(overlay.focusQuestion()).toBe(true)
    expect(focuses()).toContain('focus:overlay')
  })
})
