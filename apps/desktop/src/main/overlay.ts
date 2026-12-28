import { join } from 'node:path'
import { reloadAfterCrash } from './crashReload'
import { WebContentsView, type BaseWindow } from 'electron'
import {
  EMPTY_OVERLAY,
  type LinkPreviewState,
  overlayBounds,
  type AppLinkPromptState,
  type AuthPopupState,
  type PasswordPromptState,
  type PasswordSuggestState,
  type BookmarkEdit,
  type BookmarkEditorState,
  type ChromeEvents,
  type CleanupPopupState,
  type ExtensionsPopupState,
  type DownloadsPopupState,
  LIST_EVENT_CHANNELS,
  LISTS_POPUP,
  type ListsPopupState,
  type ListView,
  placeLists,
  type SiteShade,
  type DownloadAction,
  isDownloadAction,
  type PageRect,
  type OverlayState,
  type OverlayView,
  type PermissionPopupState,
  type QrResultState,
  type TabId,
  type TabSearchRow,
  type PutAwayTab,
  type TabTextMatch,
  MAX_ADDRESS_CHARS,
  MAX_TAB_TEXT_QUERY,
  type TabSearchState,
  type WorkspaceEdit,
  type WorkspaceEditorState,
  type SiteControlsState,
  type SiteAction,
  isSiteAction,
  PALETTE_POPUP, isWorkspaceSchedule, placeWorkspaceEditor, type PaletteState,
  type MenuPopupState,
  type MenuRow } from '@scbrowser/shared'

import { route, unroute } from './ipcRouter'
import { justPressed, setMenuHost, trackPresses } from './themedMenus'

const TOAST_MS = 3000

/**
 * A transparent view kept above every tab so chrome UI popups can draw over web pages.
 * It's resized to just the area its popups cover, so the rest of the page stays clickable.
 */
export class Overlay {
  readonly view: WebContentsView
  private state: OverlayState = EMPTY_OVERLAY
  private permission: PermissionPopupState | null = null
  private palette: PaletteState | null = null
  private tabSearch: TabSearchState | null = null
  private appLink: AppLinkPromptState | null = null
  private extensionsPopup: ExtensionsPopupState | null = null
  private extensionsPopupClosedAt = 0
  private extensionFrame: PageRect | null = null
  /** An extension's panel, kept above this view so that its frame can draw behind it. */
  private above: WebContentsView | null = null
  /** A link preview's page, kept above the card the overlay draws for it. */
  private previewView: WebContentsView | null = null
  private linkPreview: LinkPreviewState | null = null
  private qrResult: QrResultState | null = null
  private toast: OverlayView['toast'] = null
  private toastAction: (() => void) | null = null
  private bookmarkEditor: BookmarkEditorState | null = null
  private auth: AuthPopupState | null = null
  private passwordPrompt: PasswordPromptState | null = null
  private passwordSuggest: PasswordSuggestState | null = null
  private cleanup: CleanupPopupState | null = null
  private workspaceEditor: WorkspaceEditorState | null = null
  private siteControls: SiteControlsState | null = null
  private downloads: DownloadsPopupState | null = null
  private downloadsClosedAt = 0
  private siteShade: SiteShade | null = null
  /** The list open under one of the new topbar's buttons. */
  private lists: ListsPopupState | null = null
  private listsClosed: { view: ListView; at: number } | null = null
  /** A menu drawn in place of the system's, and what to tell when it closes. */
  private menu: MenuPopupState | null = null
  private menuPick: ((id: number | null) => void) | null = null
  private menuKey = 0
  private readonly closeMenuOnResize = () => {
    this.closeMenu()
    this.closeLists()
  }
  private toastTimer: ReturnType<typeof setTimeout> | undefined
  private destroyed = false
  private readonly channels: string[] = []
  /** Kept for tearing down: by then the view's own may be gone. */
  private readonly routed: Electron.WebContents
  /** Opened from the keyboard, on one of the browser's buttons, which has the keys again once it's closed. */
  private fromButton = false
  /** The browser's own controls, the window's page, told when a menu opens and closes over them. */
  private readonly chromeUi: Electron.WebContents | undefined

  constructor(
    private readonly window: BaseWindow,
    onPick: (index: number) => void,
    onPermission: (requestId: number, allow: boolean) => void,
    private readonly hooks: {
      onPaletteRun: (id: string) => void
      onAppLinkAnswer: (choice: 'open' | 'always' | 'cancel') => void
      onQrAnswer: (choice: 'open' | 'copy' | 'close') => void
      onExtensionsAction: (action: 'open' | 'pin' | 'menu' | 'store' | 'manage', id: string, x: number, y: number) => void
      onTabSearchPick: (id: TabId, find: string | null) => void
      onTabSearchText: (query: string) => Promise<TabTextMatch[]>
      onTabSearchRemove: (id: TabId) => void
      onTabSearchReopen: (key: string) => void
      onBookmarkSave: (edit: BookmarkEdit) => string | null
      onBookmarkRemove: (id: number) => void
      onAnswerAction: (action: ChromeEvents['omnibox:answer-action']) => void
      onAnswerLink: (href: string) => void
      onAuth: (requestId: number, login: { username: string; password: string } | null) => void
      onPasswordAnswer: (choice: 'save' | 'never' | 'dismiss') => void
      onPasswordSuggest: (choice: string) => void
      onCleanup: (ids: TabId[] | null) => void
      onWorkspaceSave: (edit: WorkspaceEdit) => void
      onWorkspaceRemove: (id: string) => void
      onSiteAction: (action: SiteAction) => void
      onDownloadsAction: (id: string, action: DownloadAction) => void
      onDownloadsAll: () => void
      onDownloadsDrag: (id: string) => void
      onDownloadsClear: () => void
      onDownloadsEvery: (action: 'pause' | 'resume') => void
      onListsShown: (view: ListView | null) => void
      onPopupClosed: () => void
      onTooltipCleared: () => void
      onPreviewAction: (action: 'open' | 'background' | 'split' | 'close' | 'summarise') => void
    }
  ) {
    this.view = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, '../preload/overlay.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    this.view.setBackgroundColor('#00000000')
    this.view.setVisible(false)
    window.contentView.addChildView(this.view)

    const contents = this.view.webContents
    this.routed = contents
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    route(contents, 'overlay:pick', (event, index: unknown) => {
      if (event.sender !== contents) throw new Error('Rejected overlay:pick from untrusted sender')
      if (!Number.isInteger(index)) throw new Error('Invalid arguments for overlay:pick')
      onPick(index as number)
    })
    route(contents, 'overlay:permission', (event, requestId: unknown, allow: unknown) => {
      if (event.sender !== contents) throw new Error('Rejected overlay:permission from untrusted sender')
      if (!Number.isInteger(requestId) || typeof allow !== 'boolean') throw new Error('Invalid arguments')
      onPermission(requestId as number, allow)
      this.hooks.onPopupClosed()
    })
    const fromOverlay = (event: Electron.IpcMainInvokeEvent) => {
      if (event.sender !== contents) throw new Error('Rejected bookmark edit from untrusted sender')
    }
    route(contents, 'overlay:bookmark-save', (event, edit: unknown) => {
      fromOverlay(event)
      const { id, title, url, groupId } = (edit ?? {}) as BookmarkEdit
      if (!Number.isInteger(id) || typeof title !== 'string' || title.length > 1024 || typeof url !== 'string' || url.length > MAX_ADDRESS_CHARS) throw new Error('Invalid bookmark')
      if (groupId !== null && !Number.isInteger(groupId)) throw new Error('Invalid group')
      const problem = this.hooks.onBookmarkSave({ id, title, url, groupId })
      if (!problem) this.closeBookmarkEditor()
      return problem
    })
    route(contents, 'overlay:bookmark-remove', (event, id: unknown) => {
      fromOverlay(event)
      if (!Number.isInteger(id)) throw new Error('Invalid bookmark')
      this.hooks.onBookmarkRemove(id as number)
      this.closeBookmarkEditor()
    })
    route(contents, 'overlay:bookmark-close', (event) => {
      fromOverlay(event)
      this.closeBookmarkEditor()
    })
    route(contents, 'overlay:palette-run', (event, id: unknown) => {
      if (event.sender !== contents) throw new Error('Rejected overlay:palette-run from untrusted sender')
      if (typeof id !== 'string') throw new Error('Invalid arguments')
      this.closePalette(false)
      // What it does is to the page.
      hooks.onPopupClosed()
      hooks.onPaletteRun(id)
    })
    route(contents, 'overlay:palette-close', (event, back: unknown) => {
      if (event.sender !== contents) throw new Error('Rejected overlay:palette-close from untrusted sender')
      this.closePalette(back === true)
    })
    const handle = (channel: string, listener: (...args: unknown[]) => void) => {
      this.channels.push(channel)
      route(contents, channel, (_event, ...args: unknown[]) => listener(...args))
    }
    handle('overlay:answer-action', (action) => {
      if (action === 'close' || action === 'continue' || action === 'stop') this.hooks.onAnswerAction(action)
    })
    handle('overlay:answer-link', (href) => {
      if (typeof href === 'string' && href.length <= 8192) this.hooks.onAnswerLink(href)
    })
    handle('overlay:auth', (requestId, login) => {
      if (!Number.isInteger(requestId)) throw new Error('Invalid arguments')
      const { username, password } = (login ?? {}) as { username?: unknown; password?: unknown }
      const answer = typeof username === 'string' && typeof password === 'string' && username.length <= 1024 && password.length <= 4096 ? { username, password } : null
      this.hooks.onAuth(requestId as number, answer)
      this.hooks.onPopupClosed()
    })
    handle('overlay:password-answer', (choice) => {
      if (choice !== 'save' && choice !== 'never' && choice !== 'dismiss') throw new Error('Invalid arguments')
      this.hooks.onPasswordAnswer(choice)
      this.hooks.onPopupClosed()
    })
    handle('overlay:password-suggest', (choice) => {
      if (typeof choice !== 'string' || choice.length > 200) throw new Error('Invalid arguments')
      this.passwordSuggest = null
      this.render()
      this.hooks.onPasswordSuggest(choice)
    })
    handle('overlay:cleanup', (ids) => {
      const list = Array.isArray(ids) && ids.every(Number.isInteger) ? (ids as TabId[]) : null
      this.cleanup = null
      this.render()
      this.hooks.onCleanup(list)
      this.giveBackKeys()
    })
    handle('overlay:workspace-save', (edit) => {
      const { id, name, focus, schedule, vpn } = (edit ?? {}) as WorkspaceEdit
      if ((id !== null && typeof id !== 'string') || typeof name !== 'string' || name.length > 40 || typeof focus !== 'boolean' || typeof vpn !== 'boolean') throw new Error('Invalid workspace')
      if (schedule !== null && !isWorkspaceSchedule(schedule)) throw new Error('Invalid schedule')
      this.hooks.onWorkspaceSave({ id, name, focus, schedule, vpn })
      this.closeWorkspaceEditor()
    })
    handle('overlay:workspace-remove', (id) => {
      if (typeof id !== 'string') throw new Error('Invalid workspace')
      this.hooks.onWorkspaceRemove(id)
      this.closeWorkspaceEditor()
    })
    handle('overlay:workspace-close', () => this.closeWorkspaceEditor())
    handle('overlay:workspace-hours', (shown) => {
      if (typeof shown !== 'boolean') throw new Error('Invalid arguments')
      if (!this.workspaceEditor) return
      this.workspaceEditor = placeWorkspaceEditor({ ...this.workspaceEditor, hours: shown }, this.window.getContentBounds())
      this.render()
    })
    handle('overlay:site-action', (action) => {
      if (!isSiteAction(action)) throw new Error('Invalid site action')
      this.hooks.onSiteAction(action)
    })
    handle('overlay:site-close', (back) => {
      this.siteControls = null
      this.render()
      if (back === true) this.giveBackKeys()
    })
    handle('overlay:question-leave', () => this.hooks.onPopupClosed())
    handle('overlay:tooltip-clear', () => this.clearTooltip())
    handle('overlay:toast-action', () => {
      const run = this.toastAction
      clearTimeout(this.toastTimer)
      this.toast = null
      this.toastAction = null
      this.render()
      // The press on its button brought the keys here, and there's nothing left to have them.
      this.hooks.onPopupClosed()
      run?.()
    })
    handle('overlay:preview-action', (action) => {
      if (action !== 'open' && action !== 'background' && action !== 'split' && action !== 'close' && action !== 'summarise') throw new Error('Invalid arguments')
      this.hooks.onPreviewAction(action)
    })
    handle('overlay:app-link-answer', (choice) => {
      if (choice !== 'open' && choice !== 'always' && choice !== 'cancel') throw new Error('Invalid arguments')
      this.hooks.onAppLinkAnswer(choice)
      this.hooks.onPopupClosed()
    })
    handle('overlay:qr-answer', (choice) => {
      if (choice !== 'open' && choice !== 'copy' && choice !== 'close') throw new Error('Invalid arguments')
      this.hooks.onQrAnswer(choice)
      this.hooks.onPopupClosed()
    })
    handle('overlay:extensions-action', (action, id, x, y) => {
      if (action !== 'open' && action !== 'pin' && action !== 'menu' && action !== 'store' && action !== 'manage') throw new Error('Invalid arguments')
      if (typeof id !== 'string' || !Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Invalid arguments')
      if (action !== 'pin') this.closeExtensionsPopup()
      // The menu it's about to open gives the keys back to what has them now, which mustn't be this list, as it's gone.
      if (action === 'menu') this.giveBackKeys()
      this.hooks.onExtensionsAction(action, id, x as number, y as number)
    })
    handle('overlay:extensions-close', (back) => {
      this.closeExtensionsPopup()
      if (back === true) this.giveBackKeys()
    })
    handle('overlay:downloads-action', (id, action) => {
      if (typeof id !== 'string' || !isDownloadAction(action)) throw new Error('Invalid arguments')
      // Opening the file or its folder is the end of it; pausing and the rest keep the panel up.
      if (action === 'open' || action === 'show') {
        this.closeDownloads()
        this.giveBackKeys()
      }
      this.hooks.onDownloadsAction(id, action)
    })
    handle('overlay:downloads-all', () => {
      this.closeDownloads()
      this.hooks.onDownloadsAll()
    })
    handle('overlay:downloads-close', (back) => {
      this.closeDownloads()
      if (back === true) this.giveBackKeys()
    })
    handle('overlay:lists-height', (height) => {
      if (!this.lists || !Number.isFinite(height)) return
      const fitting = Math.max(LISTS_POPUP.minHeight, Math.min(this.lists.maxHeight, Math.round(height as number)))
      if (fitting === this.lists.height) return
      this.lists = { ...this.lists, height: fitting }
      this.render()
    })
    handle('overlay:lists-close', (back) => {
      this.closeLists()
      if (back === true) this.giveBackKeys()
    })
    handle('overlay:downloads-drag', (id) => typeof id === 'string' && this.hooks.onDownloadsDrag(id))
    handle('overlay:downloads-clear', () => this.hooks.onDownloadsClear())
    handle('overlay:downloads-every', (action) => {
      if (action !== 'pause' && action !== 'resume') throw new Error('Invalid arguments')
      this.hooks.onDownloadsEvery(action)
    })
    const tabArg = (id: unknown) => {
      if (!Number.isInteger(id)) throw new Error('Invalid tab')
      return id as TabId
    }
    handle('overlay:tab-search-pick', (id, find) => {
      const tab = tabArg(id)
      if (find !== undefined && (typeof find !== 'string' || find.length > MAX_TAB_TEXT_QUERY)) throw new Error('Invalid arguments')
      this.tabSearch = null
      this.render()
      this.hooks.onTabSearchPick(tab, find?.trim() ? find.trim() : null)
    })
    handle('overlay:tab-search-text', (query) => {
      if (typeof query !== 'string' || query.length > MAX_TAB_TEXT_QUERY) throw new Error('Invalid arguments')
      return this.hooks.onTabSearchText(query)
    })
    handle('overlay:tab-search-remove', (id) => this.hooks.onTabSearchRemove(tabArg(id)))
    handle('overlay:tab-search-reopen', (key) => {
      if (typeof key !== 'string' || !/^(closed|archived|snoozed):[\w-]{1,64}$/.test(key)) throw new Error('Invalid arguments')
      this.tabSearch = null
      this.render()
      this.hooks.onTabSearchReopen(key)
    })
    handle('overlay:tab-search-close', (back) => this.closeTabSearch(back === true))
    handle('overlay:menu-pick', (key, id) => {
      if (key !== this.menu?.key) return
      this.closeMenu(Number.isInteger(id) ? (id as number) : null)
    })
    setMenuHost(window, this)
    window.on('resize', this.closeMenuOnResize)
    // The browser's own controls are the window's page; the overlay's popups sit wherever it's been put.
    const own = (window as BaseWindow & { webContents?: Electron.WebContents }).webContents
    this.chromeUi = own
    if (own) trackPresses(window, own, () => ({ x: 0, y: 0 }))
    trackPresses(window, contents, () => this.view.getBounds())
    // A crashed overlay shouldn't take popups down for the rest of the session.
    reloadAfterCrash(contents)
    // A menu covers the whole window and only its page can close it: with the page gone it would be
    // an invisible sheet over everything, and whoever opened it would wait for an answer forever.
    contents.on('render-process-gone', () => this.closeMenu())
    // The page that comes back (or one that finished loading after a popup was asked for) starts
    // empty, so it's told what's open.
    contents.on('did-finish-load', () => this.render())

    if (process.env.ELECTRON_RENDERER_URL) void contents.loadURL(`${process.env.ELECTRON_RENDERER_URL}/overlay.html`)
    else void contents.loadFile(join(__dirname, '../renderer/overlay.html'))
  }

  /**
   * Covers the window while it's open, as the system's menus take the next click wherever it lands.
   * It goes over everything, including an extension's popup or a link preview, whose pages are views
   * kept above this one: opened on them, it would otherwise be drawn underneath.
   */
  openMenu(menu: { x: number; y: number; rows: MenuRow[]; name?: string }, onPick: (id: number | null) => void): void {
    this.closeMenu()
    const { width, height } = this.window.getContentBounds()
    this.menu = { ...menu, area: { x: 0, y: 0, width, height }, key: ++this.menuKey }
    this.menuPick = onPick
    this.render()
    if (this.above || this.previewView) this.raise()
    // Before it takes the keys, so the blur that follows reads as the menu's.
    this.tellChromeUi(true)
    this.view.webContents.focus()
  }

  get menuOpen(): boolean {
    return this.menu !== null
  }

  /** Closes the menu, running the row picked, if any. */
  closeMenu(id: number | null = null): void {
    if (!this.menu) return
    const pick = this.menuPick
    this.menu = null
    this.menuPick = null
    this.render()
    // The views it went over go back on top.
    if (this.above || this.previewView) this.raise()
    this.tellChromeUi(false)
    pick?.(id)
  }

  private tellChromeUi(menuOpen: boolean): void {
    if (this.chromeUi && !this.chromeUi.isDestroyed()) this.chromeUi.send('ui:menu-open', menuOpen)
  }

  /** A popup takes the keys, noting whether a button was pressed for it with Enter or Space. */
  private takeKeys(): void {
    const own = this.chromeUi
    this.fromButton = !!own && !own.isDestroyed() && own.isFocused() && !justPressed(this.window)
    this.view.webContents.focus()
  }

  /**
   * One was closed from inside it, with Escape or its cross, rather than by a press somewhere else, which has
   * the keys now. They go back to its button, or to the page for whoever opened it with the mouse.
   */
  private giveBackKeys(): void {
    if (this.fromButton && this.chromeUi && !this.chromeUi.isDestroyed()) this.chromeUi.focus()
    else this.hooks.onPopupClosed()
  }

  /** F6, while a question is up: they come by themselves and leave the page its keys, so there's no other way to them. False when there's none. */
  focusQuestion(): boolean {
    if (!this.permission && !this.passwordPrompt && !this.appLink && !this.qrResult) return false
    this.view.webContents.focus()
    return true
  }

  openBookmarkEditor(editor: BookmarkEditorState): void {
    this.bookmarkEditor = editor
    this.render()
    this.takeKeys()
  }

  private closeBookmarkEditor(): void {
    this.bookmarkEditor = null
    this.render()
    this.giveBackKeys()
  }

  setAuth(auth: AuthPopupState | null): void {
    const changed = !this.auth !== !auth
    this.auth = auth
    this.render()
    if (changed && this.previewView) this.raise()
    if (auth) this.view.webContents.focus()
  }

  /** It doesn't take focus, as the person is usually still typing or waiting for the next page. */
  setPasswordPrompt(prompt: PasswordPromptState | null): void {
    this.passwordPrompt = prompt
    this.render()
  }

  /** Like the save offer, it leaves focus in the page, so typing carries on into the field. */
  setPasswordSuggest(suggest: PasswordSuggestState | null): void {
    if (!suggest && !this.passwordSuggest) return
    this.passwordSuggest = suggest
    this.render()
  }

  /** For whoever went down into it from the field with the arrow keys. */
  focusPasswordSuggest(): void {
    if (!this.passwordSuggest) return
    this.passwordSuggest = { ...this.passwordSuggest, keys: true }
    this.render()
    this.view.webContents.focus()
  }

  get suggestingPasswords(): boolean {
    return this.passwordSuggest !== null
  }

  setAppLink(prompt: AppLinkPromptState | null): void {
    const changed = !this.appLink !== !prompt
    this.appLink = prompt
    this.render()
    if (changed && this.previewView) this.raise()
  }

  /** It leaves focus in the page, as someone who double-clicked may be about to do something else. */
  setQrResult(result: QrResultState | null): void {
    if (!result && !this.qrResult) return
    this.qrResult = result
    this.render()
  }

  /** For one asked for from the menu, so the keyboard reaches it. */
  focusQrResult(): void {
    if (this.qrResult) this.view.webContents.focus()
  }

  /** Pressing the button again closes it: the list has just gone, as the press took its focus. */
  openExtensionsPopup(popup: ExtensionsPopupState, refresh = false): void {
    if (refresh) {
      if (this.extensionsPopup) this.extensionsPopup = popup
      return this.render()
    }
    if (this.extensionsPopup) return this.closeExtensionsPopup()
    if (Date.now() - this.extensionsPopupClosedAt < 250) return
    this.extensionsPopup = popup
    this.render()
    this.takeKeys()
  }

  /** Pressing the button again closes it; `started` only ever opens it, as a download begins. */
  toggleDownloads(popup: DownloadsPopupState, started: boolean): void {
    if (this.downloads && !started) return this.closeDownloads()
    if (!started && Date.now() - this.downloadsClosedAt < 250) return
    this.downloads = popup
    this.render()
    if (!started) this.takeKeys()
  }

  get downloadsOpen(): boolean {
    return this.downloads !== null
  }

  updateDownloads(items: DownloadsPopupState['items'], previews?: DownloadsPopupState['previews']): void {
    if (!this.downloads) return
    this.downloads = { ...this.downloads, items, ...(previews ? { previews } : {}) }
    this.render()
  }

  closeDownloads(): void {
    if (!this.downloads) return
    this.downloads = null
    this.downloadsClosedAt = Date.now()
    this.render()
  }

  /** Popups follow the window's colour, whether or not one is open just now. */
  setSiteShade(shade: SiteShade | null): void {
    this.siteShade = shade
    this.render()
  }

  /** Its own button closes it again: the list has just gone, as the press took its focus. Another button swaps it. */
  toggleLists(view: ListView, anchor: PageRect): void {
    if (this.lists?.view === view) return this.closeLists()
    if (this.listsClosed?.view === view && Date.now() - this.listsClosed.at < 250) return
    this.lists = placeLists(view, anchor, this.window.getContentBounds())
    this.render()
    this.hooks.onListsShown(view)
    this.takeKeys()
  }

  /** What the open list follows, such as the tabs; the browser UI is told the same. */
  sendToLists(channel: string, ...payload: unknown[]): void {
    const contents = this.view.webContents
    if (this.lists && (LIST_EVENT_CHANNELS as readonly string[]).includes(channel) && !contents.isDestroyed()) contents.send(channel, ...payload)
  }

  closeLists(): void {
    if (!this.lists) return
    this.listsClosed = { view: this.lists.view, at: Date.now() }
    this.lists = null
    this.render()
    this.hooks.onListsShown(null)
  }

  private closeExtensionsPopup(): void {
    if (!this.extensionsPopup) return
    this.extensionsPopup = null
    this.extensionsPopupClosedAt = Date.now()
    this.render()
  }

  setExtensionFrame(rect: PageRect | null, view: WebContentsView | null): void {
    this.extensionFrame = rect
    this.above = view
    this.render()
    if (view) this.raise()
  }

  openCleanup(cleanup: CleanupPopupState): void {
    this.cleanup = cleanup
    this.render()
    this.takeKeys()
  }

  openWorkspaceEditor(editor: Omit<WorkspaceEditorState, 'y'>): void {
    this.workspaceEditor = placeWorkspaceEditor(editor, this.window.getContentBounds())
    this.render()
    this.takeKeys()
  }

  openSiteControls(state: SiteControlsState): void {
    this.siteControls = state
    this.render()
    this.takeKeys()
  }

  /** Redraws it after a change, keeping where it is. */
  updateSiteControls(state: Omit<SiteControlsState, 'x' | 'y'> | null): void {
    if (!this.siteControls) return
    if (!state) return this.closeSiteControls()
    this.siteControls = { ...state, x: this.siteControls.x, y: this.siteControls.y }
    this.render()
  }

  get siteControlsOpen(): boolean {
    return this.siteControls !== null
  }

  /** Where the padlock's panel is, while it's open. */
  siteControlsAt(): { x: number; y: number } | null {
    return this.siteControls && { x: this.siteControls.x, y: this.siteControls.y }
  }

  closeSiteControls(): void {
    if (!this.siteControls) return
    this.siteControls = null
    this.render()
    this.hooks.onPopupClosed()
  }

  private closeWorkspaceEditor(): void {
    this.workspaceEditor = null
    this.render()
    this.giveBackKeys()
  }

  /** The pointer has moved on, so the chrome UI's leave event may never come. */
  clearTooltip(): void {
    if (!this.state.tooltip) return
    this.state = { ...this.state, tooltip: null }
    this.render()
    this.hooks.onTooltipCleared()
  }

  /** Re-stacks the overlay on top; call after adding tab views. */
  raise(): void {
    if (this.destroyed) return
    const { contentView } = this.window
    contentView.addChildView(this.view)
    if (this.above) contentView.addChildView(this.above)
    if (this.previewView) contentView.addChildView(this.previewView)
    // An open menu stays over them all, and a question from a previewed page over that page.
    if ((this.menu && (this.above || this.previewView)) || ((this.permission || this.auth || this.appLink) && this.previewView)) contentView.addChildView(this.view)
  }

  setLinkPreview(state: LinkPreviewState | null, view: WebContentsView | null): void {
    const added = view && view !== this.previewView
    this.linkPreview = state
    this.previewView = view
    this.render()
    if (added) this.raise()
  }

  set(state: OverlayState): void {
    this.state = state
    this.render()
  }

  setPermission(permission: PermissionPopupState | null): void {
    const changed = !this.permission !== !permission
    this.permission = permission
    this.render()
    if (changed && this.previewView) this.raise()
  }

  /** A note in the corner for a few seconds, with one button when `action` is given (longer then). */
  showToast(text: string, x: number, y: number, action?: { label: string; run: () => void }): void {
    this.toast = { text, x, y, ...(action ? { action: action.label } : {}) }
    this.toastAction = action?.run ?? null
    this.render()
    clearTimeout(this.toastTimer)
    this.toastTimer = setTimeout(() => {
      this.toast = null
      this.toastAction = null
      this.render()
    }, action ? TOAST_MS * 2 : TOAST_MS)
  }

  private centred(): { x: number; y: number } {
    const { width } = this.window.getContentBounds()
    return { x: Math.max(PALETTE_POPUP.inset, Math.round((width - PALETTE_POPUP.width) / 2)), y: PALETTE_POPUP.top }
  }

  togglePalette(extra: Pick<PaletteState, 'recent' | 'skills' | 'hidden' | 'keys'> = { recent: [], skills: [] }): void {
    if (this.palette) {
      this.closePalette()
      return
    }
    this.tabSearch = null
    this.palette = { ...this.centred(), ...extra }
    this.render()
    this.takeKeys()
  }

  toggleTabSearch(rows: TabSearchRow[], putAway: PutAwayTab[] = []): void {
    if (this.tabSearch) {
      this.closeTabSearch()
      return
    }
    this.palette = null
    this.tabSearch = { rows, putAway, ...this.centred() }
    this.render()
    this.takeKeys()
  }

  /** Keeps an open list true to the tabs, as rows can be closed from it. */
  updateTabSearch(rows: TabSearchRow[]): void {
    if (!this.tabSearch) return
    this.tabSearch = { ...this.tabSearch, rows }
    this.render()
  }

  private closeTabSearch(back = true): void {
    if (!this.tabSearch) return
    this.tabSearch = null
    this.render()
    if (back) this.giveBackKeys()
  }

  private closePalette(back = true): void {
    if (!this.palette) return
    this.palette = null
    this.render()
    if (back) this.giveBackKeys()
  }

  private current(): OverlayView {
    return { ...this.state, passwordPrompt: this.passwordPrompt, passwordSuggest: this.passwordSuggest, permission: this.permission, palette: this.palette, tabSearch: this.tabSearch, appLink: this.appLink, extensionsPopup: this.extensionsPopup, extensionFrame: this.extensionFrame, siteShade: this.siteShade, toast: this.toast, bookmarkEditor: this.bookmarkEditor, auth: this.auth, cleanup: this.cleanup, workspaceEditor: this.workspaceEditor, linkPreview: this.linkPreview, siteControls: this.siteControls, downloads: this.downloads, lists: this.lists, qrResult: this.qrResult, menu: this.menu }
  }

  private render(): void {
    // What's drawn here can still be taken back as the window goes, and asking a closed window its size throws.
    if (this.destroyed || this.window.isDestroyed()) return
    const bounds = overlayBounds(this.current())
    if (!bounds) {
      this.view.setVisible(false)
      this.send()
      return
    }
    const { width, height } = this.window.getContentBounds()
    const x = Math.max(0, Math.floor(bounds.x))
    const y = Math.max(0, Math.floor(bounds.y))
    this.view.setBounds({
      x,
      y,
      width: Math.max(1, Math.min(width - x, Math.ceil(bounds.x + bounds.width) - x)),
      height: Math.max(1, Math.min(height - y, Math.ceil(bounds.y + bounds.height) - y))
    })
    this.send()
    this.view.setVisible(true)
  }

  destroy(): void {
    // First, so closing an open menu below draws nothing: this runs once the window has gone, and
    // asking a closed window its size throws, which would cut its `closed` handler short.
    this.destroyed = true
    this.closeMenu()
    setMenuHost(this.window, null)
    this.window.off('resize', this.closeMenuOnResize)
    clearTimeout(this.toastTimer)
    unroute(this.routed)
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close()
  }

  private send(): void {
    const contents = this.view.webContents
    if (contents.isDestroyed()) return
    // The overlay lays popups out relative to its own top-left corner.
    const origin = this.view.getBounds()
    contents.send('overlay:state', { state: this.current(), origin: { x: origin.x, y: origin.y } })
  }
}
