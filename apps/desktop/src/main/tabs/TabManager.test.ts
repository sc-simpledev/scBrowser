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
    openHandler: ((details: { url: string; disposition: string; features: string }) => unknown) | null = null
    setWindowOpenHandler(handler: (details: { url: string; disposition: string; features: string }) => unknown) {
      this.openHandler = handler
    }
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

/** Whether a tab's page is drawn, as the fake view records it. */
const shown = (tabs: ReturnType<typeof setup>, id: number) => (tabs as unknown as { tabs: Map<number, { view: { getVisible(): boolean } | null }> }).tabs.get(id)?.view?.getVisible()

describe('TabManager hiding pages', () => {
  it('keeps pages hidden for the update screen when another tab is picked, or a drag ends', () => {
    const hidden: boolean[] = []
    const tabs = setup()
    ;(tabs as unknown as { options: { onResizing: (hidden: boolean) => void } }).options.onResizing = (value) => hidden.push(value)
    const first = tabs.create('https://first.example/')
    const second = tabs.create('https://second.example/')
    tabs.setPagesHidden(true)
    expect(shown(tabs, second)).toBe(false)
    tabs.activate(first)
    expect(shown(tabs, first)).toBe(false)
    tabs.setResizing(true)
    tabs.setResizing(false)
    expect(shown(tabs, first)).toBe(false)
    expect(hidden.at(-1)).toBe(true)
    tabs.create('https://third.example/')
    expect(shown(tabs, tabs.active!.id)).toBe(false)

    tabs.setPagesHidden(false)
    expect(shown(tabs, tabs.active!.id)).toBe(true)
    expect(hidden.at(-1)).toBe(false)
  })
})

describe('TabManager undoing a close', () => {
  it('brings back the tab a note names, even after others closed', () => {
    const tabs = setup()
    const named = tabs.create('https://named.example/')
    const later = tabs.create('https://later.example/')
    tabs.create('https://open.example/')
    const reopen = tabs.closeForUndo(named)
    tabs.close(later)
    reopen!()
    expect(tabs.active?.url).toBe('https://named.example/')
    expect(tabs.recentlyClosed().map((tab) => tab.url)).toEqual(['https://later.example/'])
    // Once back, the note's button does nothing more.
    reopen!()
    expect(tabs.recentlyClosed().map((tab) => tab.url)).toEqual(['https://later.example/'])
  })

  it('offers nothing back for a tab that is not remembered', () => {
    const tabs = setup()
    const page = tabs.create('https://page.example/')
    const blank = tabs.create()
    tabs.close(page)
    expect(tabs.closeForUndo(blank)).toBeNull()
    expect(tabs.recentlyClosed().map((tab) => tab.url)).toEqual(['https://page.example/'])
  })
})

describe('TabManager keeping websites away from scTerra\'s pages', () => {
  type Page = { emit: (event: string, details: unknown) => void; openHandler: (details: { url: string; disposition: string; features: string }) => unknown }
  const navigate = (page: Page, url: string) => {
    let stopped = false
    page.emit('will-navigate', { url, preventDefault: () => (stopped = true) })
    return !stopped
  }

  it('lets scTerra\'s own pages lead to each other, but not a website or reader view', () => {
    const tabs = setup()
    const settings = tabs.contentsFor(tabs.create('sc://settings/'))! as unknown as Page
    const site = tabs.contentsFor(tabs.create('https://site.example/'))! as unknown as Page
    // Reader view shows the website's own article, links and all.
    const reader = tabs.contentsFor(tabs.create('sc://reader/?id=1&url=https%3A%2F%2Fsite.example%2F'))! as unknown as Page
    expect(navigate(settings, 'sc://passwords/')).toBe(true)
    expect(navigate(site, 'sc://passwords/')).toBe(false)
    expect(navigate(reader, 'sc://passwords/')).toBe(false)
    expect(navigate(reader, 'https://other.example/')).toBe(true)
  })

  it('opens no tab of scTerra\'s pages from a link in reader view', () => {
    const tabs = setup()
    const reader = tabs.contentsFor(tabs.create('sc://reader/?id=1&url=https%3A%2F%2Fsite.example%2F'))! as unknown as Page
    const before = tabs.snapshot().tabs.length
    expect(reader.openHandler({ url: 'sc://passwords/', disposition: 'foreground-tab', features: '' })).toEqual({ action: 'deny' })
    expect(tabs.snapshot().tabs).toHaveLength(before)
    const settings = tabs.contentsFor(tabs.create('sc://settings/'))! as unknown as Page
    settings.openHandler({ url: 'sc://passwords/', disposition: 'foreground-tab', features: '' })
    expect(tabs.snapshot().tabs).toHaveLength(before + 2)
  })
})

describe('TabManager putting a site back to the default zoom (1.1.7)', () => {
  it('zooms only that site’s tabs, and their zoom badge follows', () => {
    const tabs = setup()
    const news = tabs.create('https://news.example/a')
    const other = tabs.create('https://other.example/')
    tabs.setZoom(news, 1.5)
    tabs.setZoom(other, 1.25)
    tabs.zoomWhere((url) => url.startsWith('https://news.example/'), 1)
    const zoom = (id: number) => tabs.snapshot().tabs.find((tab) => tab.id === id)!.zoomPercent
    expect(zoom(news)).toBe(100)
    expect(zoom(other)).toBe(125)
  })
})
