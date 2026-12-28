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
    /** Chromium's zoom is a site's, not a page's. */
    private static readonly zooms = new Map<string, number>()
    getZoomFactor = () => FakeContents.zooms.get(new URL(this.url).host) ?? 1
    setZoomFactor(factor: number) {
      FakeContents.zooms.set(new URL(this.url).host, factor)
    }
    async executeJavaScript() {}
    title = ''
    getTitle = () => this.title
  }
  class View {
    addChildView() {}
    removeChildView() {}
    private bounds = { x: 0, y: 0, width: 0, height: 0 }
    setBounds(bounds: { x: number; y: number; width: number; height: number }) {
      this.bounds = bounds
    }
    getBounds = () => this.bounds
  }
  class WebContentsView extends View {
    readonly webContents = new FakeContents()
    private visible = true
    background = '#ffffff'
    setBackgroundColor(colour: string) {
      this.background = colour
    }
    setBorderRadius() {}
    setVisible(visible: boolean) {
      this.visible = visible
    }
    getVisible = () => this.visible
  }
  return { app: { getAppMetrics: () => [] }, nativeTheme: { shouldUseDarkColors: false }, session: { fromPartition: () => ({}) }, nativeImage: {}, dialog: {}, View, WebContentsView }
})

const { TabManager } = await import('./TabManager')

/** A page's parts that a test may stand in for. */
interface FakePage {
  navigationHistory: { restore: unknown }
  loadURL: unknown
}

function setup(onTabCreated: (contents: unknown) => void = () => undefined) {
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
    onTabCreated,
    onTabClosed: noop,
    onActivate: noop,
    onNewTabLoaded: noop,
    onVisit: noop,
    onTitle: noop,
    onFavicon: noop,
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
    onAppLink: noop,
    autoPictureInPicture: () => true
  })
  return tabs
}

describe('before a page is drawn (1.3.0)', () => {
  it('scTerra’s own is dark when the browser is, and a website keeps the white it counts on', async () => {
    const { nativeTheme } = await import('electron')
    const background = (tabs: InstanceType<typeof TabManager>, id: number) => (tabs as unknown as { tabs: Map<number, { view: { background: string } }> }).tabs.get(id)!.view.background
    Object.assign(nativeTheme, { shouldUseDarkColors: true })
    const tabs = setup()
    const own = tabs.create('sc://newtab/')
    const site = tabs.create('https://a.example/')
    Object.assign(nativeTheme, { shouldUseDarkColors: false })
    expect(background(tabs, own)).not.toBe('#ffffff')
    expect(background(tabs, site)).toBe('#ffffff')
    ;(tabs.contentsFor(own) as unknown as { emit: (event: string, details: object) => void }).emit('did-start-navigation', { isMainFrame: true, url: 'https://a.example/' })
    expect(background(tabs, own)).toBe('#ffffff')
  })
})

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

describe('TabManager split view with a pair left earlier', () => {
  it('doesn’t bring that pair back around a tab that’s being put to sleep', () => {
    const tabs = setup()
    const [left, right] = [tabs.create('https://left.example/'), tabs.create('https://right.example/')]
    tabs.startSplit(left)
    // A new tab parks the pair, and is put beside one of them instead.
    const other = tabs.create('https://other.example/')
    tabs.startSplit(left)
    tabs.activate(left)
    tabs.close(other)
    expect(tabs.active?.id).toBe(left)
    expect(tabs.sleep(left)).toBe(true)
    expect([tabs.active?.id, tabs.splitPair()]).toEqual([right, null])
  })
})

describe('TabManager split view after a restart', () => {
  it('has each page on the side it was, whichever was open', () => {
    const tabs = setup()
    const [left, right] = [tabs.create('https://left.example/'), tabs.create('https://right.example/')]
    tabs.splitWith(right, 'right', left)
    tabs.setSplitRatio(0.3)
    expect([tabs.splitPair(), tabs.active?.id]).toEqual([[left, right], right])
    const { tabs: kept, activeIndex, split, splitRatio } = tabs.session()
    const later = setup()
    later.restore(kept, activeIndex, split, splitRatio)
    expect(later.splitPair()!.map((id) => later.snapshot().tabs.find((tab) => tab.id === id)!.url)).toEqual(['https://left.example/', 'https://right.example/'])
    expect([later.active?.url, later.snapshot().splitRatio]).toEqual(['https://right.example/', 0.3])
  })
})

describe('TabManager waking a tab', () => {
  it('leaves the page alone when its load was cut short, by pressing Back, say, and loads it plainly only when its history is no good', async () => {
    let made: (contents: FakePage) => void = () => undefined
    const tabs = setup((contents) => made(contents as FakePage))
    const wake = async (problem: Error) => {
      const id = tabs.create('https://slow.example/')
      tabs.create('https://other.example/')
      tabs.sleep(id)
      const restored = vi.fn(() => Promise.reject(problem))
      const loaded = vi.fn(async () => undefined)
      made = (contents) => {
        contents.navigationHistory.restore = restored
        contents.loadURL = loaded
      }
      tabs.activate(id)
      made = () => undefined
      await vi.waitFor(() => expect(restored).toHaveBeenCalled())
      await new Promise((done) => setTimeout(done, 0))
      return loaded.mock.calls
    }
    // As Electron says it: another load has started, or the site can't be reached (did-fail-load shows that).
    expect(await wake(Object.assign(new Error('ERR_ABORTED (-3)'), { errno: -3, code: 'ERR_ABORTED' }))).toEqual([])
    expect(await wake(Object.assign(new Error('ERR_NAME_NOT_RESOLVED (-105)'), { errno: -105, code: 'ERR_NAME_NOT_RESOLVED' }))).toEqual([])
    expect(await wake(new Error('Invalid index.'))).toEqual([['https://slow.example/']])
  })
})

describe('TabManager leaving a workspace', () => {
  it('brings a split back when the person comes back, and floats a video playing in it, as opening another tab does', () => {
    const tabs = setup()
    tabs.setWorkspaces([{ id: 'main', name: 'Main', focus: false }, { id: 'play', name: 'Play', focus: false }])
    const [left, right] = ['left', 'right'].map((name) => tabs.create(`https://${name}.example/`))
    tabs.activate(left!)
    tabs.startSplit(right!)
    const page = tabs.contentsFor(left!)! as unknown as { mainFrame: unknown; emit: (event: string, ...args: unknown[]) => void }
    const asked: string[] = []
    const frame = { executeJavaScript: async (code: string) => void asked.push(code) }
    page.mainFrame = { framesInSubtree: [frame], ...frame }
    page.emit('media-started-playing')
    page.emit('audio-state-changed', { audible: true })
    tabs.switchWorkspace('play')
    expect(tabs.splitPair()).toBeNull()
    expect(asked.some((code) => code.includes('requestPictureInPicture'))).toBe(true)
    tabs.switchWorkspace('main')
    expect([tabs.splitPair(), tabs.active?.id]).toEqual([[left, right], left])
  })
})

describe('TabManager sorting tabs into groups', () => {
  it('keeps a group in one piece when a tab left out of the sorting was in it', () => {
    const tabs = setup()
    const [a, b, c] = ['a', 'b', 'c'].map((name) => tabs.create(`https://${name}.example/`))
    tabs.setGroup([c!], 'Work')
    tabs.applyGroups([{ name: 'Work', ids: [a!] }])
    expect(tabs.snapshot().tabs.map((tab) => [tab.id, tab.group])).toEqual([[a, 'Work'], [c, 'Work'], [b, null]])
  })

  it('joins a group given the name of another to it, rather than leaving one in two places', () => {
    const tabs = setup()
    const [a, b, c] = ['a', 'b', 'c'].map((name) => tabs.create(`https://${name}.example/`))
    tabs.setGroup([a!], 'Work')
    tabs.setGroup([c!], 'Later')
    tabs.renameGroup('Later', 'Work')
    expect(tabs.snapshot().tabs.map((tab) => [tab.id, tab.group])).toEqual([[a, 'Work'], [c, 'Work'], [b, null]])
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

describe('TabManager closing several tabs', () => {
  const saved = (name: string, group: string | null = null) => ({ url: `https://${name}.example/`, title: name, faviconUrl: null, container: null, group, pinned: false, workspace: 'main', entries: [{ url: `https://${name}.example/`, title: name }], entryIndex: 0 }) as never
  const left = (tabs: ReturnType<typeof setup>) => tabs.snapshot().tabs.map((tab) => tab.title)

  it('never loads a sleeping tab only to close it, and lands where closing them one by one would', () => {
    for (const [close, remain, open] of [
      [(tabs) => tabs.closeAfter(tabs.snapshot().tabs[0]!.id), ['a'], 'a'],
      [(tabs) => tabs.closeOthers(tabs.snapshot().tabs[4]!.id), ['e'], 'e'],
      [(tabs) => tabs.closeGroup('G'), ['a', 'e'], 'e'],
      [(tabs) => tabs.closeMany(tabs.snapshot().tabs.slice(1, 4).map((tab) => tab.id)), ['a', 'e'], 'e']
    ] as [(tabs: ReturnType<typeof setup>) => unknown, string[], string][]) {
      let loaded = 0
      const tabs = setup(() => loaded++)
      tabs.restore([saved('a'), saved('b', 'G'), saved('c', 'G'), saved('d', 'G'), saved('e')], 1)
      expect(loaded).toBe(1)
      close(tabs)
      expect([left(tabs), tabs.active?.title]).toEqual([remain, open])
      // The one that was open, and the one that's left open.
      expect(loaded).toBe(2)
      // Reopened, they sit as they did.
      tabs.reopenClosedMany(5 - remain.length)
      expect(left(tabs).filter((name) => !remain.includes(name))).toEqual(['a', 'b', 'c', 'd', 'e'].filter((name) => !remain.includes(name)))
    }
  })
})

describe('TabManager closing every tab there is', () => {
  it('loads none of the sleeping ones on the way, and leaves a new tab', () => {
    let loaded = 0
    const tabs = setup(() => loaded++)
    const one = (name: string) => ({ url: `https://${name}.example/`, title: name, faviconUrl: null, container: null, group: 'G', pinned: false, workspace: 'main', entries: [{ url: `https://${name}.example/`, title: name }], entryIndex: 0 }) as never
    tabs.restore([one('a'), one('b'), one('c'), one('d')], 1)
    tabs.closeGroup('G')
    expect(tabs.snapshot().tabs.map((tab) => tab.url)).toEqual(['sc://newtab'])
    expect(tabs.active?.url).toBe('sc://newtab')
    // The one that was open, and the new one.
    expect(loaded).toBe(2)
    tabs.reopenClosedMany(4)
    expect(tabs.snapshot().tabs.map((tab) => tab.title)).toEqual(['', 'a', 'b', 'c', 'd'])
  })
})

describe('TabManager groups with one name in two workspaces', () => {
  /** What's shown, as "group:tab". */
  const shown = (tabs: ReturnType<typeof setup>) => tabs.snapshot().tabs.map((tab) => `${tab.group ?? ''}:${new URL(tab.url).host[0]}`)
  const two = () => {
    const tabs = setup()
    tabs.setWorkspaces([{ id: 'main', name: 'Personal', focus: false }, { id: 'work', name: 'Work', focus: false }])
    const tab = (name: string, workspace: string) => ({ url: `https://${name}.example/`, title: name, faviconUrl: null, container: null, group: null, pinned: false, workspace, entries: [{ url: `https://${name}.example/`, title: name }], entryIndex: 0 }) as never
    tabs.restore([tab('a', 'main'), tab('b', 'main'), tab('c', 'main'), tab('x', 'work'), tab('y', 'work')], 0)
    const id = (name: string) => tabs.snapshot().tabs.find((one) => one.title === name)!.id
    const [a, c] = [id('a'), id('c')]
    tabs.setGroup([a], tabs.freshGroupName())
    tabs.switchWorkspace('work')
    tabs.setGroup([id('x')], tabs.freshGroupName())
    return { tabs, c, y: id('y') }
  }

  it('keeps each together in its own, when a tab joins or a workspace’s tabs move in', () => {
    const { tabs, c, y } = two()
    expect(shown(tabs)).toEqual(['Group 1:x', ':y'])
    tabs.switchWorkspace('main')
    tabs.setGroup([c], 'Group 1')
    expect(shown(tabs)).toEqual(['Group 1:a', 'Group 1:c', ':b'])
    tabs.switchWorkspace('work')
    tabs.moveToWorkspace([y], 'main')
    tabs.removeWorkspace('work')
    expect(shown(tabs)).toEqual(['Group 1:a', 'Group 1:c', 'Group 1:x', ':b', ':y'])
  })

  it('removes the groups of the workspace in view, not another’s', () => {
    const { tabs } = two()
    tabs.clearGroups()
    expect(shown(tabs)).toEqual([':x', ':y'])
    tabs.switchWorkspace('main')
    expect(shown(tabs)).toEqual(['Group 1:a', ':b', ':c'])
  })
})

describe('TabManager dropping one tab on another', () => {
  const four = () => {
    const tabs = setup()
    const ids = ['a', 'b', 'c', 'd'].map((name) => tabs.create(`https://${name}.dev/`))
    const shown = () => tabs.snapshot().tabs.filter((tab) => ids.includes(tab.id)).map((tab) => `${'abcd'[ids.indexOf(tab.id)]}${tab.group ? `:${tab.group}` : ''}`)
    return { tabs, ids: ids as [number, number, number, number], shown }
  }

  it('starts a group of the two, where the one dropped on is', () => {
    const { tabs, ids, shown } = four()
    tabs.groupWith(ids[0], ids[2])
    expect(shown()).toEqual(['b', 'c:Group 1', 'a:Group 1', 'd'])
  })

  it('joins the group the other is in, leaving its own', () => {
    const { tabs, ids, shown } = four()
    tabs.setGroup([ids[0], ids[1]], 'Work')
    tabs.setGroup([ids[2]], 'Trip')
    tabs.groupWith(ids[1], ids[2])
    expect(shown()).toEqual(['a:Work', 'c:Trip', 'b:Trip', 'd'])
    // Out of a group on to a tab with none: a new one, never the old one's name.
    tabs.groupWith(ids[0], ids[3])
    expect(shown()).toEqual(['c:Trip', 'b:Trip', 'd:Group 1', 'a:Group 1'])
  })

  it('leaves pinned tabs, and a tab on itself, alone', () => {
    const { tabs, ids, shown } = four()
    tabs.setPinned(ids[0], true)
    tabs.groupWith(ids[0], ids[1])
    tabs.groupWith(ids[1], ids[0])
    tabs.groupWith(ids[2], ids[2])
    tabs.groupWith(ids[2], 9999)
    expect(shown()).toEqual(['a', 'b', 'c', 'd'])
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

  it('brings back the one picked from a list, however many closed since it opened', () => {
    const tabs = setup()
    const [first, second] = [tabs.create('https://first.example/'), tabs.create('https://second.example/')]
    tabs.create('https://open.example/')
    tabs.close(first)
    const [listed] = tabs.recentlyClosed()
    tabs.close(second)
    tabs.reopenClosedKey(listed!.key)
    expect(tabs.active?.url).toBe('https://first.example/')
    // Gone from the list by now.
    tabs.reopenClosedKey(listed!.key)
    expect(tabs.recentlyClosed().map((tab) => tab.url)).toEqual(['https://second.example/'])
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

  it('has the badge of the site’s other tabs follow, as Chromium zooms them too', () => {
    const tabs = setup()
    const first = tabs.create('https://paper.example/a')
    tabs.setZoom(tabs.create('https://paper.example/b'), 1.5)
    expect(tabs.snapshot().tabs.find((tab) => tab.id === first)!.zoomPercent).toBe(150)
  })
})

/** Reaches a private option, as the caller would have given it. */
const option = (tabs: ReturnType<typeof setup>, options: Record<string, unknown>) => Object.assign((tabs as unknown as { options: Record<string, unknown> }).options, options)
/** Something the page's contents say. */
const says = (tabs: ReturnType<typeof setup>, id: number, event: string, ...rest: unknown[]) => (tabs.contentsFor(id) as unknown as { emit: (event: string, ...rest: unknown[]) => void }).emit(event, {}, ...rest)
const saved = (name: string, more: Record<string, unknown> = {}) => ({ url: `https://${name}.example/`, title: name, faviconUrl: null, container: null, group: null, pinned: false, workspace: 'main', entries: [{ url: `https://${name}.example/`, title: name }], entryIndex: 0, ...more }) as never
const twoWorkspaces = [{ id: 'main', name: 'Personal', focus: false }, { id: 'work', name: 'Work', focus: false, vpn: true }]

describe('TabManager full screen video left some other way than Escape', () => {
  const withVideo = () => {
    const tabs = setup()
    const full: boolean[] = []
    option(tabs, { onFullscreen: (on: boolean) => full.push(on) })
    tabs.setWorkspaces(twoWorkspaces)
    tabs.setPageRect({ x: 240, y: 48, width: 960, height: 752 })
    const video = tabs.create('https://video.example/')
    return { tabs, full, video }
  }
  const area = (tabs: ReturnType<typeof setup>) => tabs.shownBounds(tabs.contentsFor(tabs.active!.id)!)

  it('gives the toolbar back when another workspace is opened', () => {
    const { tabs, full, video } = withVideo()
    says(tabs, video, 'enter-html-full-screen')
    expect(area(tabs)).toEqual({ x: 0, y: 0, width: 1200, height: 800 })
    tabs.switchWorkspace('work')
    expect(full).toEqual([true, false])
    expect(area(tabs)).toEqual({ x: 240, y: 48, width: 960, height: 752 })
  })

  it('shows both sides of split view when the other side is picked', () => {
    const { tabs, full, video } = withVideo()
    const notes = tabs.create('https://notes.example/')
    tabs.activate(video)
    tabs.startSplit(notes)
    says(tabs, video, 'enter-html-full-screen')
    expect(shown(tabs, notes)).toBe(false)
    tabs.activate(notes)
    expect(full).toEqual([true, false])
    expect([shown(tabs, video), shown(tabs, notes)]).toEqual([true, true])
  })
})

describe('TabManager opening a tab of another workspace', () => {
  it('opens the workspace as picking it would, with its VPN and focus mode, and wakes only that tab', () => {
    let loaded = 0
    const tabs = setup(() => loaded++)
    tabs.setWorkspaces(twoWorkspaces)
    const opened: string[] = []
    option(tabs, { onWorkspaceChange: (next: { id: string }) => opened.push(next.id) })
    tabs.restore([saved('home'), saved('mail', { workspace: 'work' }), saved('call', { workspace: 'work' })], 0)
    // Coming back to where the last session was isn't a change of workspace.
    expect([opened, loaded]).toEqual([[], 1])
    const call = tabs.searchRows().find((row) => row.title === 'call')!.id
    tabs.activate(call)
    expect([tabs.active?.title, tabs.workspace.id, opened, loaded]).toEqual(['call', 'work', ['work'], 2])
  })
})

describe('TabManager putting tabs to sleep', () => {
  const HALF_HOUR = 30 * 60_000

  it('leaves a call alone that’s only quiet for a moment, and a song just paused', () => {
    const tabs = setup()
    const call = tabs.create('https://call.example/')
    tabs.create('https://notes.example/')
    vi.useFakeTimers({ now: Date.now() + 2 * HALF_HOUR })
    try {
      says(tabs, call, 'audio-state-changed')
      const heard = Date.now()
      tabs.sleepIdle(HALF_HOUR, heard + 60_000)
      expect(tabs.contentsFor(call)).toBeDefined()
      tabs.sleepIdle(HALF_HOUR, heard + HALF_HOUR)
      expect(tabs.contentsFor(call)).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves a page alone while words typed in it are still there, and one that’s recording', async () => {
    const tabs = setup()
    const [form, call] = [tabs.create('https://form.example/'), tabs.create('https://call.example/')]
    tabs.create('https://open.example/')
    const page = tabs.contentsFor(form)! as unknown as { executeJavaScriptInIsolatedWorld: () => Promise<boolean> }
    let words = true
    page.executeJavaScriptInIsolatedWorld = async () => words
    says(tabs, form, 'input-event', { type: 'char' })
    tabs.noteCapture(tabs.contentsFor(call)!)
    const later = async () => {
      tabs.sleepIdle(HALF_HOUR, Date.now() + 2 * HALF_HOUR)
      await new Promise((done) => setTimeout(done, 0))
      return [form, call].map((id) => tabs.contentsFor(id) !== undefined)
    }
    expect([await later(), await later()]).toEqual([[true, true], [true, true]])
    expect(tabs.archiveIdle(0, Date.now() + 1000)).toEqual([])
    // Sent, and the call left: the next look finds nothing to keep it for, and the one after lets it sleep.
    words = false
    says(tabs, call, 'did-navigate', 'https://call.example/bye')
    expect(await later()).toEqual([true, false])
    expect(await later()).toEqual([false, false])
  })

  it('keeps a page that nothing could load again, and doesn’t save it for later', () => {
    const tabs = setup()
    const made = tabs.create('blob:https://bank.example/0b1f')
    tabs.create('https://open.example/')
    tabs.sleepIdle(0, Date.now() + 1000)
    expect(tabs.sleep(made)).toBe(false)
    expect(tabs.contentsFor(made)).toBeDefined()
    expect(tabs.session().tabs.map((tab) => tab.url)).toEqual(['https://open.example/'])
    tabs.close(made)
    expect(tabs.recentlyClosed()).toEqual([])
  })

  it('forgets that a page had stopped answering, as the one that loads next hasn’t', () => {
    const tabs = setup()
    const stuck = tabs.create('https://stuck.example/')
    tabs.create('https://other.example/')
    says(tabs, stuck, 'unresponsive')
    const state = () => tabs.snapshot().tabs.find((tab) => tab.id === stuck)!
    expect(state().unresponsive).toBe(true)
    tabs.sleep(stuck)
    tabs.activate(stuck)
    expect(state().unresponsive).toBeFalsy()
  })
})

describe('TabManager loading a forgotten site’s page again', () => {
  it('notes no visit until the person does something there', () => {
    const tabs = setup()
    const visits: string[] = []
    option(tabs, { onVisit: (url: string) => visits.push(url) })
    const id = tabs.create('https://site.example/')
    tabs.putAway((url) => url.startsWith('https://site.example/'))()
    says(tabs, id, 'did-navigate', 'https://site.example/')
    says(tabs, id, 'did-navigate-in-page', 'https://site.example/#top', true)
    expect(visits).toEqual([])
    says(tabs, id, 'input-event', { type: 'mouseDown' })
    says(tabs, id, 'did-navigate', 'https://site.example/next')
    expect(visits).toEqual(['https://site.example/next'])
  })
})

describe('TabManager and a muted site', () => {
  it('isn’t muted by hand once the tab was saved, so unmuting the site lets it be heard', () => {
    const tabs = setup()
    let muted = true
    option(tabs, { siteMuted: () => muted })
    const radio = tabs.create('https://radio.example/')
    says(tabs, radio, 'did-navigate', 'https://radio.example/')
    expect(tabs.active?.muted).toBe(true)
    const kept = tabs.session().tabs
    expect(kept[0]!.muted).toBe(false)

    // After a restart, or in the window it was moved to.
    const later = setup()
    option(later, { siteMuted: () => muted })
    later.restore(kept, 0)
    says(later, later.active!.id, 'did-navigate', 'https://radio.example/')
    expect(later.active?.muted).toBe(true)
    muted = false
    later.refreshSiteMutes()
    expect(later.active?.muted).toBe(false)
  })

  it('keeps a tab muted by hand', () => {
    const tabs = setup()
    tabs.setMuted(tabs.create('https://radio.example/'), true)
    expect(tabs.session().tabs[0]!.muted).toBe(true)
  })
})

describe('TabManager page titles', () => {
  it('drops the last page’s title on a page that has none', () => {
    const tabs = setup()
    const id = tabs.create('https://site.example/')
    const page = tabs.contentsFor(id) as unknown as { title: string }
    page.title = 'Welcome'
    says(tabs, id, 'page-title-updated', 'Welcome')
    says(tabs, id, 'did-navigate', 'https://site.example/notes.txt')
    // What Chromium gives for a page with no title.
    page.title = 'site.example/notes.txt'
    says(tabs, id, 'dom-ready')
    expect(tabs.active?.title).toBe('site.example/notes.txt')
  })
})

describe('TabManager links from a tab in a group', () => {
  it('open after the group, in order, and a closed tab goes back into its own', () => {
    const tabs = setup()
    option(tabs, { popupsAllowed: () => true })
    tabs.restore([saved('a', { group: 'G' }), saved('b', { group: 'G' }), saved('c')], 0)
    const names = () => tabs.snapshot().tabs.map((tab) => `${tab.group ?? ''}:${new URL(tab.url).host.split('.')[0]}`)
    const a = tabs.active!.id
    const page = tabs.contentsFor(a) as unknown as { openHandler: (details: { url: string; disposition: string; features: string }) => unknown }
    for (const name of ['one', 'two']) page.openHandler({ url: `https://${name}.example/`, disposition: 'background-tab', features: '' })
    expect(names()).toEqual(['G:a', 'G:b', ':one', ':two', ':c'])
    const c = tabs.snapshot().tabs.at(-1)!.id
    tabs.close(tabs.snapshot().tabs[1]!.id)
    tabs.activate(c)
    tabs.reopenClosed()
    expect(names()).toEqual(['G:a', 'G:b', ':one', ':two', ':c'])
  })
})
