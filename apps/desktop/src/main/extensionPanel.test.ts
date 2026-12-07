import { describe, expect, it, vi } from 'vitest'

/** Just enough of a native view for a side panel to open in. */
vi.mock('electron', () => {
  class WebContentsView {
    visible = true
    readonly webContents = { session: {}, loadURL: async () => undefined, isDestroyed: () => false, close: () => undefined, id: 1 }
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
  const window = { contentView: { addChildView: () => undefined, removeChildView: () => undefined }, isDestroyed: () => false }
  const noop = () => undefined
  const kv = { get: () => ({ ext: { path } }), set: noop }
  const panels = new SidePanels(kv as never, {
    window: () => window as never,
    activeTab: () => undefined,
    prepare: noop,
    raiseOverlay: noop,
    onPanel: noop,
    onSettings: noop,
    showInPopover: () => false,
    closePopover: noop
  })
  return { panels, session: { extensions: { getExtension: () => ({ name: 'Notes' }) } } as never }
}

function openPanel() {
  const { panels, session } = makePanels()
  panels.open('ext', session)
  const view = (panels as unknown as { view: { visible: boolean } }).view
  return { panels, visible: () => view.visible }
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
    const { panels, visible } = openPanel()
    expect(visible()).toBe(true)
    // A video fills the window, and meanwhile the update screen (or a drag) hides the pages too.
    panels.setHidden(true, 'fullscreen')
    panels.setHidden(true, 'pages')
    panels.setHidden(false, 'pages')
    expect(visible()).toBe(false)
    panels.setHidden(false, 'fullscreen')
    expect(visible()).toBe(true)
  })
})
