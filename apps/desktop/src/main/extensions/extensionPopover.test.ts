import { describe, expect, it, vi } from 'vitest'

type Listener = (...args: unknown[]) => unknown

const electron = vi.hoisted(() => {
  class FakeContents {
    private listeners = new Map<string, Listener[]>()
    on(event: string, listener: Listener) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
      return this
    }
    once(event: string, listener: Listener) {
      return this.on(event, listener)
    }
    emit(event: string, ...args: unknown[]) {
      for (const listener of this.listeners.get(event) ?? []) listener(...args)
    }
    loadURL() {
      return Promise.resolve()
    }
    isDevToolsOpened() {
      return false
    }
    isDestroyed() {
      return false
    }
    focused = false
    focus() {
      this.focused = true
    }
    isFocused() {
      return this.focused
    }
    close() {}
  }
  class WebContentsView {
    readonly webContents = new FakeContents()
    setBorderRadius() {}
    setBackgroundColor() {}
    setVisible() {}
    getVisible() {
      return false
    }
    setBounds() {}
  }
  return { WebContentsView }
})

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [{ isFocused: () => true }] },
  WebContentsView: electron.WebContentsView,
  BaseWindow: class {},
  Menu: class {},
  screen: {},
  webContents: {}
}))

const { ExtensionPopover } = await import('./extensionPopover')
const { setMenuHost } = await import('../themedMenus')

function openPopover() {
  const window = { contentView: { addChildView: () => undefined, removeChildView: () => undefined }, isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 1000, height: 700 }) }
  const focusPage = vi.fn()
  const popover = new ExtensionPopover({ anchor: () => undefined, prepare: () => undefined, frame: () => undefined, focusPage })
  popover.open({ extensionId: 'ext', url: 'chrome-extension://ext/popup.html', session: {} as never, window: window as never, kind: 'tall' })
  const view = (popover as unknown as { view: InstanceType<typeof electron.WebContentsView> }).view
  return { popover, window, view, focusPage }
}

describe('an extension’s popup', () => {
  it('closes when focus moves on', () => {
    const { popover, view, focusPage } = openPopover()
    view.webContents.emit('blur')
    expect(popover.extensionId).toBeNull()
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('gives the page the keys on Escape, as nothing else would have them and no shortcut would work (1.3.0)', () => {
    const { popover, window, view, focusPage } = openPopover()
    view.webContents.focus()
    view.webContents.emit('before-input-event', { preventDefault: () => undefined }, { type: 'keyDown', key: 'Escape' })
    expect(popover.extensionId).toBeNull()
    expect(focusPage).toHaveBeenCalledWith(window)
  })

  it('stays while a menu scTerra draws has taken the keys from it, so the menu’s Copy and Paste still have it to act on', () => {
    const { popover, window, view } = openPopover()
    setMenuHost(window as never, { openMenu: () => undefined, closeMenu: () => undefined, menuOpen: true })
    view.webContents.emit('blur')
    expect(popover.extensionId).toBe('ext')
    setMenuHost(window as never, null)
  })
})
