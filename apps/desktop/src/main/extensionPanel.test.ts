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

function openPanel() {
  const window = { contentView: { addChildView: () => undefined, removeChildView: () => undefined }, isDestroyed: () => false }
  const noop = () => undefined
  const kv = { get: () => ({ ext: { path: 'panel.html' } }), set: noop }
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
  panels.open('ext', { extensions: { getExtension: () => ({ name: 'Notes' }) } } as never)
  const view = (panels as unknown as { view: { visible: boolean } }).view
  return { panels, visible: () => view.visible }
}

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
