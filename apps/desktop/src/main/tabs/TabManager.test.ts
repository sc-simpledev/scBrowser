import { describe, expect, it, vi } from 'vitest'

/** Just enough of a page's WebContents for TabManager to make, show, sleep and close tabs. */
vi.mock('electron', async () => {
  const { EventEmitter: Emitter } = await import('node:events')
  class FakeContents extends Emitter {
    private static nextId = 1
    readonly id = FakeContents.nextId++
    readonly session = {}
    private url = ''
    private destroyed = false
    readonly navigationHistory = {
      canGoBack: () => false,
      canGoForward: () => false,
      getAllEntries: () => (this.url ? [{ url: this.url, title: '' }] : []),
      getActiveIndex: () => 0,
      restore: async ({ entries, index }: { entries: { url: string }[]; index: number }) => void (this.url = entries[index]?.url ?? '')
    }
    async loadURL(url: string) {
      this.url = url
    }
    getURL = () => this.url
    isDestroyed = () => this.destroyed
    close() {
      this.destroyed = true
      this.emit('destroyed')
    }
    setWindowOpenHandler() {}
    setAudioMuted() {}
    focus() {}
    stopFindInPage() {}
    isLoading = () => false
    isCurrentlyAudible = () => false
    getZoomFactor = () => 1
    setZoomFactor() {}
    async executeJavaScript() {}
  }
  class WebContentsView {
    readonly webContents = new FakeContents()
    private visible = true
    setBorderRadius() {}
    setVisible(visible: boolean) {
      this.visible = visible
    }
    getVisible = () => this.visible
    setBounds() {}
    getBounds = () => ({ x: 0, y: 0, width: 0, height: 0 })
  }
  return { app: { getAppMetrics: () => [] }, session: { fromPartition: () => ({}) }, nativeImage: {}, dialog: {}, WebContentsView }
})

const { TabManager } = await import('./TabManager')

function setup() {
  const window = {
    contentView: { addChildView: () => undefined, removeChildView: () => undefined },
    getContentBounds: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
    isDestroyed: () => false,
    close: () => undefined
  }
  const noop = () => undefined
  const tabs = new TabManager(window as never, {
    closeWhenEmpty: () => false,
    devToolsWidth: () => 400,
    quietMedia: () => false,
    onDevToolsWidth: noop,
    onDevToolsCreated: noop,
    onChange: noop,
    onTabCreated: noop,
    onTabClosed: noop,
    onActivate: noop,
    onNewTabLoaded: noop,
    onVisit: noop,
    onTitle: noop,
    onFavicon: noop,
    onPageLoaded: noop,
    onFound: noop,
    onFullscreen: noop,
    engine: () => ({ id: 'test', name: 'Test', template: 'https://search.example/?q=%s' }) as never,
    errorUrl: (url) => `sc://error/?url=${encodeURIComponent(url)}`,
    prepareSession: noop,
    onLogin: noop,
    zoomFor: () => 1,
    onZoom: noop,
    onWorkspaceChange: noop,
    newTabPage: () => null,
    onAppLink: noop
  })
  return tabs
}

describe('TabManager split view and sleep', () => {
  it('keeps the open side of split view when the other side is put to sleep', () => {
    const tabs = setup()
    const left = tabs.create('https://left.example/')
    const right = tabs.create('https://right.example/')
    tabs.create('https://neighbour.example/', { activate: false, afterId: right })
    tabs.activate(left)
    tabs.startSplit(right)
    expect(tabs.splitPair()).toEqual([left, right])

    expect(tabs.sleep(right)).toBe(true)
    expect(tabs.active?.id).toBe(left)
    expect(tabs.splitPair()).toBeNull()
  })

  it('hands over to the other side when the open side of split view sleeps', () => {
    const tabs = setup()
    const left = tabs.create('https://left.example/')
    const right = tabs.create('https://right.example/')
    tabs.create('https://neighbour.example/', { activate: false, afterId: left })
    tabs.activate(left)
    tabs.startSplit(right)

    expect(tabs.sleep(left)).toBe(true)
    expect(tabs.active?.id).toBe(right)
  })

  it('shows the other side when the open side of split view closes', () => {
    const tabs = setup()
    const left = tabs.create('https://left.example/')
    const neighbour = tabs.create('https://neighbour.example/')
    const right = tabs.create('https://right.example/')
    tabs.activate(left)
    tabs.startSplit(right)

    tabs.close(left)
    expect(tabs.active?.id).toBe(right)
    expect(tabs.active?.id).not.toBe(neighbour)
  })
})

describe('TabManager archiving', () => {
  it('leaves tabs archived for being unused out of Reopen closed tab', () => {
    const tabs = setup()
    const closed = tabs.create('https://closed.example/')
    tabs.create('https://idle.example/')
    const open = tabs.create('https://open.example/')
    tabs.close(closed)
    tabs.activate(open)

    const archived = tabs.archiveIdle(0, Date.now() + 1000)
    expect(archived.map((tab) => tab.url)).toEqual(['https://idle.example/'])
    expect(tabs.recentlyClosed().map((tab) => tab.url)).toEqual(['https://closed.example/'])
  })
})
