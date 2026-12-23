import { describe, expect, it, vi } from 'vitest'

/** Just enough of a native view for a side panel to open in. */
vi.mock('electron', () => {
  class WebContentsView {
    visible = true
    readonly webContents = { session: {}, loadURL: async () => undefined, isDestroyed: () => false, once: () => undefined, close: () => undefined, id: 1 }
    setVisible(visible: boolean) {
      this.visible = visible
    }
    setBounds() {}
  }
  return { ipcMain: { removeHandler: () => undefined, handle: () => undefined }, webContents: { getAllWebContents: () => [] }, WebContentsView }
})

const { SidePanels } = await import('./extensionPanel')

/** Side panels for one extension, `ext`, whose saved panel page is `path`. */
function makePanels(path = 'panel.html') {
  const makeWindow = () => ({ contentView: { addChildView: () => undefined, removeChildView: () => undefined }, isDestroyed: () => false }) as never
  const window = makeWindow()
  /** The window in use, where a panel opens. */
  const inUse = { window }
  const noop = () => undefined
  const kv = { get: () => ({ ext: { path } }), set: noop }
  const panels = new SidePanels(kv as never, {
    window: () => inUse.window,
    activeTab: () => undefined,
    prepare: noop,
    raiseOverlay: noop,
    onPanel: noop,
    onSettings: noop,
    showInPopover: () => false,
    closePopover: noop
  })
  return { panels, session: { extensions: { getExtension: () => ({ name: 'Notes' }) } } as never, window, inUse, makeWindow }
}

function openPanel() {
  const made = makePanels()
  made.panels.open('ext', made.session)
  return { ...made, visible: () => (made.panels as unknown as { view: { visible: boolean } }).view.visible }
}

describe('SidePanels paths', () => {
  it('takes a path an extension gave that isn’t an address at all as no panel, rather than failing every time it’s asked', () => {
    const { panels, session } = makePanels('http://[')
    expect(panels.has('ext', session)).toBe(false)
    expect(() => panels.open('ext', session)).toThrow('no side panel here')
  })
})

describe('SidePanels hiding', () => {
  it('stays hidden until every reason to hide it has ended', () => {
    const { panels, window, visible } = openPanel()
    expect(visible()).toBe(true)
    // A video fills the window, and meanwhile the update screen (or a drag) hides the pages too.
    panels.setHidden(true, 'fullscreen', window)
    panels.setHidden(true, 'pages', window)
    panels.setHidden(false, 'pages', window)
    expect(visible()).toBe(false)
    panels.setHidden(false, 'fullscreen', window)
    expect(visible()).toBe(true)
  })
  it('shows in another window while a video fills the one it was in, and in that one again after a video it closed during', () => {
    const { panels, session, window, inUse, makeWindow, visible } = openPanel()
    panels.setHidden(true, 'fullscreen', window)
    // Opened from a second window, where nothing is full screen.
    inUse.window = makeWindow()
    panels.open('ext', session)
    expect(visible()).toBe(true)
    // The video ends with no panel in its window, which still counts there.
    panels.setHidden(false, 'fullscreen', window)
    inUse.window = window
    panels.open('ext', session)
    expect(visible()).toBe(true)
  })

  it('opens out of sight while a video fills its window, and shows once it ends', () => {
    const { panels, session, window } = makePanels()
    panels.setHidden(true, 'fullscreen', window)
    panels.open('ext', session)
    const { view } = panels as unknown as { view: { visible: boolean } }
    expect(view.visible).toBe(false)
    panels.setHidden(false, 'fullscreen', window)
    expect(view.visible).toBe(true)
  })
})
