import { keyFor } from './shortcuts'
import { literal, named, viewOrigin } from './themedMenus'
import { isLocalPage, pageErrorsOf, pageErrorsTask, snippetTask } from './pageErrors'
import { clipboard, Menu, MenuItem, nativeImage, type NativeImage, type BaseWindow, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron'
import type { RewriteStyle } from '@scbrowser/ai'
import { searchAddress, searchMark, searchPlaceIcon, type SearchPlace, SNOOZE_CHOICES, SNOOZE_LABELS, snoozeUntil, appScheme, CONTAINERS, isVideoPage, MAX_MENTIONED_TABS, presetById, presetPrompt, videoReportPrompt, TRANSLATE_LANGUAGES, effectiveUrl, folderTree, isJavascriptUrl, summarisePromptFor, resolveOmniboxInput, DEFAULT_SEARCH_ENGINE, cleanUrl, highlightLink, markdownLink, isNewTabUrl, isReaderUrl, type BarItem, type Bookmark, type BookmarkGroup, type TabId, type UpdateState } from '@scbrowser/shared'
import type { BrowserActions } from './actions'
import { clickedPicture } from './pageTools/qrReader'
import { listProfiles, openProfile } from './profiles'
import type { BookmarksRepo } from './storage/bookmarks'

/** Quick things to ask about selected words, sent straight to the sidebar assistant. */
const SELECTION_PROMPTS = [
  { label: 'Explain', text: 'Explain the selected text simply.' },
  { label: 'Summarise', text: 'Summarise the selected text in a few bullet points.' },
  { label: 'Simplify', text: 'Rewrite the selected text in plain, simple English.' },
  { label: 'Translate to English', text: 'Translate the selected text into English.' },
  { label: 'Check the facts', text: 'Which claims in the selected text can be checked, and are they right? Say what you are unsure of.' }
]

export function attachPageMenu(
  contents: WebContents,
  actions: BrowserActions,
  window: BaseWindow,
  extensionItems: (contents: WebContents, params: ContextMenuParams) => Electron.MenuItem[]
): void {
  contents.on('context-menu', (_event, params) => {
    const template = pageMenu(contents, params, actions)
    const added = extensionItems(contents, params)
    if (template.length === 0 && added.length === 0) return
    const menu = Menu.buildFromTemplate(template)
    if (template.length > 0 && added.length > 0) menu.append(new MenuItem({ type: 'separator' }))
    added.forEach((item) => menu.append(item))
    // At the click, which the pointer's place in the window may not match: a page can be zoomed, and a test clicks without moving it.
    const origin = viewOrigin(window, contents)
    // Its frame, so Copy and Paste work on this page even if its window has lost the keys.
    const frame = params.frame ?? undefined
    menu.popup({ ...named('This page'), window, frame, ...(origin ? { x: Math.round(origin.x + params.x), y: Math.round(origin.y + params.y) } : {}) })
  })
}

/**
 * A menu's rows that can't be used just now are left out rather than greyed, so the tab and More
 * menus only offer what works (Sleep tab on the open tab, Close other tabs with one tab, and so on).
 * Separators left at either end or doubled up go with them. Rows inside submenus are kept, as there
 * a greyed row can be the only explanation, such as "No notifications from sites yet".
 */
export function withoutGreyed(template: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  const kept = template.filter((item) => item.type === 'separator' || item.enabled !== false)
  return kept.filter((item, index) => item.type !== 'separator' || (index > 0 && index < kept.length - 1 && kept[index - 1]!.type !== 'separator'))
}

/**
 * Related rows under one, so a long menu stays short enough to read at a glance. What can't be used
 * just now is left out, one row left is shown by itself rather than behind a submenu, and none is nothing.
 */
export function together(label: string, rows: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  const kept = withoutGreyed(rows)
  return kept.length > 1 ? [{ label, submenu: kept }] : kept
}

/** The usual language first, which also takes a translated page back to the original. */
function translateRows(actions: BrowserActions): MenuItemConstructorOptions[] {
  const usual = actions.translateLanguage()
  return [
    { label: `Into ${usual} (or back to the original)`, click: () => actions.translatePage() },
    { type: 'separator' },
    ...TRANSLATE_LANGUAGES.filter((language) => language !== usual).map((language) => ({ label: language, click: () => actions.translatePage(language) }))
  ]
}

/** Text from a page, cut to fit a menu row. On Windows and Linux an ampersand would mark a shortcut key. */
function quoted(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const short = line.length > 28 ? `${line.slice(0, 28)}…` : line
  return `“${process.platform === 'darwin' ? short : short.replaceAll('&', '&&')}”`
}

function pageMenu(contents: WebContents, params: ContextMenuParams, actions: BrowserActions): MenuItemConstructorOptions[] {
  const { tabs } = actions
  const openInTab = (url: string) => tabs.create(url, { activate: false, afterId: tabs.active?.id, container: tabs.active?.container })
  const groups: MenuItemConstructorOptions[][] = []
  const isWeb = (url: string) => /^https?:/i.test(url)
  const sourcePage = /^(https?|file):/i.test(params.pageURL)
  const secret = params.formControlType === 'input-password'
  const selection = params.selectionText.trim()
  const readQr = { label: 'Read QR code', click: () => actions.readQr(contents, params.srcURL, params.x, params.y) }

  if (isWeb(params.linkURL)) {
    groups.push([
      { label: 'Open link in new tab', click: () => openInTab(params.linkURL) },
      { label: 'Open link in new window', click: () => actions.openWindow(params.linkURL, tabs.active?.container) },
      { label: 'Open link in split view', click: () => tabs.startSplit(openInTab(params.linkURL)) },
      { label: 'Preview link', click: () => actions.previewLink(params.linkURL, contents) },
      { label: 'Save link as…', click: () => contents.downloadURL(params.linkURL) },
      { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) },
      // Only where there's something to take off, like utm_source or fbclid.
      ...(cleanUrl(params.linkURL) !== params.linkURL ? [{ label: 'Copy clean link', click: () => clipboard.writeText(cleanUrl(params.linkURL)) }] : []),
      ...(params.linkText.trim() ? [{ label: 'Copy link text', click: () => clipboard.writeText(params.linkText.trim()) }] : [])
    ])
  } else if (appScheme(params.linkURL)) {
    groups.push([
      { label: 'Open link in app', click: () => actions.openAppLink(params.linkURL, params.pageURL, contents) },
      { label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) }
    ])
  }
  if (params.mediaType === 'image' && params.srcURL) {
    // A website can name one of scTerra's own pages as a picture's address, which mustn't open from it,
    // nor from reader view, which shows the website's own article.
    const opens = !/^sc:/i.test(params.srcURL) || (/^sc:/i.test(params.pageURL) && !isReaderUrl(params.pageURL))
    groups.push([
      ...(opens ? [{ label: 'Open image in new tab', click: () => openInTab(params.srcURL) }] : []),
      { label: 'Save image as…', click: () => contents.downloadURL(params.srcURL) },
      { label: 'Copy image', click: () => contents.copyImageAt(params.x, params.y) },
      { label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) },
      ...(sourcePage ? [{ type: 'separator' as const }, { label: 'Ask AI about this image', click: () => actions.askAboutImage(contents, params.srcURL, params.x, params.y) }, readQr] : [])
    ])
  }
  if (params.mediaType === 'video' || params.mediaType === 'audio') {
    const kind = params.mediaType
    groups.push([
      // Streams play from `blob:` addresses, which mean nothing outside the page.
      ...(isWeb(params.srcURL)
        ? [
            { label: `Open ${kind} in new tab`, click: () => openInTab(params.srcURL) },
            { label: `Save ${kind} as…`, click: () => contents.downloadURL(params.srcURL) },
            { label: `Copy ${kind} address`, click: () => clipboard.writeText(params.srcURL) }
          ]
        : []),
      ...(kind === 'video'
        ? [
            {
              label: 'Picture in picture',
              // Browsers only allow this from a user gesture, which the second argument vouches for.
              click: () => void contents.executeJavaScript(`(document.elementFromPoint(${Math.round(params.x)}, ${Math.round(params.y)})?.closest('video') ?? document.querySelector('video'))?.requestPictureInPicture()`, true).catch(() => undefined)
            }
          ]
        : [])
    ])
  }
  if (params.misspelledWord) {
    groups.push([
      ...(params.dictionarySuggestions.length > 0
        ? params.dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) }))
        : [{ label: 'No suggestions', enabled: false }]),
      { type: 'separator' as const },
      { label: 'Add to dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }
    ])
  }
  if (params.isEditable) {
    if (params.selectionText && !secret) {
      const rewrite = (label: string, style: RewriteStyle) => ({ label, click: () => actions.rewrite(contents, params.selectionText, style) })
      groups.push([
        {
          label: 'Rewrite',
          submenu: [rewrite('Proofread', 'proofread'), rewrite('Shorter', 'shorter'), rewrite('Friendlier', 'friendlier'), rewrite('More formal', 'formal')]
        }
      ])
    }
    groups.push([
      { role: 'undo', label: 'Undo', enabled: params.editFlags.canUndo },
      { role: 'redo', label: 'Redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', label: 'Cut', enabled: params.editFlags.canCut },
      { role: 'copy', label: 'Copy', enabled: params.editFlags.canCopy },
      { role: 'paste', label: 'Paste', enabled: params.editFlags.canPaste },
      { role: 'pasteAndMatchStyle', label: 'Paste as plain text', enabled: params.editFlags.canPaste },
      { role: 'selectAll', label: 'Select all' },
      ...(secret ? [] : [{ type: 'separator' as const }, ...actions.autofillRows(contents), { type: 'checkbox' as const, label: 'Check spelling', checked: actions.spellCheck.enabled(), click: actions.spellCheck.toggle }])
    ])
  } else if (selection) {
    const ask = ({ label, text }: (typeof SELECTION_PROMPTS)[number]) => ({ label, click: () => actions.askAssistant({ text, selection: params.selectionText, includePage: false }) })
    groups.push([
      { role: 'copy', label: 'Copy' },
      { label: `Search for ${quoted(selection)}`, click: () => actions.searchWeb(selection) },
      {
        label: 'Ask AI',
        submenu: [
          { label: 'Ask about selection…', click: () => actions.askAssistant({ text: '', selection: params.selectionText, includePage: false }) },
          { type: 'separator' as const },
          ask(SELECTION_PROMPTS[0]!),
          { label: 'Explain with the page for context', click: () => actions.askAssistant({ text: 'Explain the selected text, using the rest of the page for context.', selection: params.selectionText, includePage: true }) },
          ...SELECTION_PROMPTS.slice(1).map(ask),
          // Only the selected words go along, as the material for the notes.
          { label: 'Make study notes from this', click: () => actions.askAssistant({ text: presetPrompt(presetById('study')!, 'the selected text', false), selection: params.selectionText, includePage: false }) }
        ]
      },
      ...(isWeb(params.pageURL) || params.pageURL.startsWith('file:') ? [{ label: 'Highlight', click: () => actions.highlight(contents, params.selectionText) }] : []),
      ...(isWeb(params.pageURL) ? [{ label: 'Try this in Terra Code', click: () => actions.sendToCode(snippetTask(params.pageURL, params.selectionText)) }] : []),
      ...(highlightLink(params.pageURL, selection)
        ? [
            {
              label: 'Copy link to highlight',
              click: () => {
                clipboard.writeText(highlightLink(cleanUrl(params.pageURL), selection)!)
                actions.notify('Link copied. It opens the page at these words')
              }
            }
          ]
        : [])
    ])
  }
  if (groups.length === 0) {
    const { navigationHistory: history } = contents
    groups.push([
      { label: 'Back', accelerator: keyFor('back'), registerAccelerator: false, enabled: history.canGoBack(), click: () => history.goBack() },
      { label: 'Forward', accelerator: keyFor('forward'), registerAccelerator: false, enabled: history.canGoForward(), click: () => history.goForward() },
      // Through the tab where there is one, as a failed page reloads the address that failed.
      {
        label: 'Reload',
        accelerator: keyFor('reload'),
        registerAccelerator: false, 
        click: () => {
          const id = tabs.tabIdFor(contents)
          if (id === null) contents.reload()
          else tabs.reload(id)
        }
      }
    ])
    groups.push([
      ...(isWeb(params.pageURL) ? [{ label: 'Save page as…', accelerator: keyFor('save-page'), registerAccelerator: false, click: actions.savePage }] : []),
      {
        label: 'Print…',
        accelerator: keyFor('print'),
        registerAccelerator: false, 
        click: () => {
          const id = tabs.tabIdFor(contents)
          if (id === null) contents.print()
          else tabs.print(id)
        }
      },
      { label: 'Screenshot', accelerator: keyFor('screenshot'), registerAccelerator: false, click: actions.screenshot },
      // A code can be drawn on the page rather than be a picture in it, as many for signing in are.
      ...(sourcePage && clickedPicture(contents) ? [readQr] : []),
      ...(isLocalPage(params.pageURL) && pageErrorsOf(contents).length > 0
        ? [
            {
              label: `Send ${pageErrorsOf(contents).length === 1 ? 'its error' : `its ${pageErrorsOf(contents).length} errors`} to Terra Code`,
              click: () => actions.sendToCode(pageErrorsTask(params.pageURL, pageErrorsOf(contents)))
            }
          ]
        : [])
    ])
    const web = isWeb(params.pageURL)
    // As a right click on a desktop offers its background: a new tab is where people look for how it all looks.
    if (isNewTabUrl(params.pageURL)) {
      groups.push([
        {
          label: 'Customise this page',
          click: () => {
            const id = tabs.tabIdFor(contents)
            if (id !== null) tabs.navigate(id, 'sc://newtab/?customise=1')
          }
        },
        { label: 'Change how scTerra looks', click: () => actions.openPage('design') }
      ])
    }
    // Grouped by what they're for: keeping the page, passing it on, asking about it, and changing the site.
    groups.push([
      ...together('Save for later', [
        { label: 'Bookmark this page', accelerator: keyFor('bookmark'), registerAccelerator: false, click: actions.toggleBookmark },
        ...(web
          ? [
              { label: 'Add to reading list', click: actions.addToReadingList },
              { label: 'Add page to the sidebar', click: actions.addToSidebar },
              { type: 'separator' as const },
              { label: 'Watch for changes', click: () => actions.watchPage(false) },
              { label: 'Watch a part of it…', click: () => actions.watchPage(true) },
              { label: 'Watched pages…', click: () => actions.openPage('watching') }
            ]
          : [])
      ]),
      ...together('Copy or share', [
        { label: 'Copy page address', click: () => clipboard.writeText(params.pageURL) },
        ...(cleanUrl(params.pageURL) !== params.pageURL ? [{ label: 'Copy clean page address', click: () => clipboard.writeText(cleanUrl(params.pageURL)) }] : []),
        ...(sourcePage ? [{ label: 'Copy as Markdown link', click: () => clipboard.writeText(markdownLink(contents.getTitle() || params.pageURL, params.pageURL)) }] : []),
        ...(web ? [{ label: 'QR code for this page', click: actions.showQr }] : [])
      ])
    ])
    if (sourcePage) {
      groups.push([
        { label: 'Reader view', accelerator: keyFor('reader'), registerAccelerator: false, click: actions.toggleReader },
        { label: 'Read aloud', click: actions.readAloud },
        { label: 'Translate page', submenu: translateRows(actions) },
        ...together('Ask AI', [
          {
            label: 'Summarise page',
            click: () => actions.askAssistant({ text: summarisePromptFor(params.pageURL), selection: null, includePage: true })
          },
          ...(web ? [{ label: 'Ask about part of the page…', click: actions.askAboutRegion }] : []),
          ...(isVideoPage(params.pageURL)
            ? [
                {
                  label: 'Make a report from this video',
                  // Its transcript goes along as the page, so the report's times can be jumped to.
                  submenu: ['study', 'brief', 'explainer'].flatMap((id) => {
                    const preset = presetById(id)
                    return preset ? [{ label: literal(preset.name), click: () => actions.askAssistant({ text: videoReportPrompt(preset), selection: null, includePage: true }) }] : []
                  })
                }
              ]
            : [])
        ]),
        ...(web
          ? together('This site', [
              { label: 'Hide part of this page…', click: actions.hidePart },
              ...(actions.hasHiddenParts(params.pageURL) ? [{ label: 'Show hidden parts again', click: actions.showHiddenParts }] : []),
              { label: 'Change how it looks with AI…', click: actions.tweakSiteHelp },
              { type: 'separator' },
              { label: 'Forget this site…', click: () => void actions.forgetSite() }
            ])
          : [])
      ])
    }
  }
  groups.push([
    ...(sourcePage ? [{ label: 'View page source', accelerator: keyFor('view-source'), click: () => tabs.create(`view-source:${params.pageURL}`, { afterId: tabs.tabIdFor(contents) ?? undefined, container: tabs.active?.container }) }] : []),
    { label: 'Inspect', accelerator: keyFor('devtools'), registerAccelerator: false, click: () => tabs.inspect(contents, params.x, params.y) }
  ])

  return groups.flatMap((group, i) => (i === 0 ? group : [{ type: 'separator' as const }, ...group]))
}

export function popupTabMenu(id: TabId, actions: BrowserActions, window: BaseWindow): void {
  const { tabs } = actions
  const { splitIds, activeId, tabs: open } = tabs.snapshot()
  const tab = open.find((other) => other.id === id)
  const web = !!tab && /^https?:/i.test(tab.url)
  const others = tabs.groupNames().filter((name) => name !== tab?.group)
  const short = (name: string) => literal(name.length > 50 ? `${name.slice(0, 49)}…` : name)
  // What's done most stays in sight; the rest is a step in, under what it's about.
  Menu.buildFromTemplate(withoutGreyed([
    { label: 'Reload', accelerator: keyFor('reload'), registerAccelerator: false, click: () => tabs.reload(id) },
    { label: 'Duplicate', click: () => tabs.duplicate(id) },
    { label: tab?.pinned ? 'Unpin tab' : 'Pin tab', click: () => tabs.setPinned(id, !tab?.pinned) },
    { label: tab?.muted ? 'Unmute tab' : 'Mute tab', click: () => tabs.setMuted(id, !tab?.muted) },
    { type: 'separator' },
    ...together('Group', [
      { label: 'New group', enabled: !tab?.pinned, click: () => tabs.setGroup([id], tabs.freshGroupName()) },
      ...(tab?.pinned ? [] : others.map((name) => ({ label: `Add to ${short(name)}`, click: () => tabs.setGroup([id], name) }))),
      ...(tab?.group ? [{ label: `Remove from ${short(tab.group)}`, click: () => tabs.setGroup([id], null) }] : []),
      { type: 'separator' },
      { label: 'Group all tabs by site', click: actions.groupBySite },
      ...(tabs.groupNames().length > 0 ? [{ label: 'Remove all tab groups', click: () => tabs.clearGroups() }] : [])
    ]),
    splitIds.length > 0
      ? { label: 'End split view', click: () => tabs.endSplit() }
      : { label: 'Open in split view', enabled: id !== activeId, click: () => tabs.startSplit(id) },
    ...together('Move or send', [
      { label: 'New window', click: () => actions.moveTabToWindow(id, 'new') },
      ...actions.otherWindows().map((other) => ({ label: short(other.title), click: () => actions.moveTabToWindow(id, other.index) })),
      { type: 'separator' },
      ...(web && actions.projectTargets().length > 0 ? [{ label: 'Add to project', submenu: actions.projectTargets().map((project) => ({ label: short(project.name), click: () => actions.addTabToProject(id, project.id) })) }] : []),
      // Through the sync folder: it opens on the other computer the next time that one syncs.
      ...(web && actions.sendTargets().length > 0 ? [{ label: 'Send to device', submenu: actions.sendTargets().map((device) => ({ label: literal(device.name), click: () => actions.sendTabTo(id, device.id) })) }] : []),
      {
        label: 'Open in container',
        submenu: [
          ...CONTAINERS.map((container) => ({ label: container.name, click: () => tabs.reopenInContainer(id, container.id) })),
          { type: 'separator' as const },
          { label: 'No container', click: () => tabs.reopenInContainer(id, null) }
        ]
      }
    ]),
    ...together('Put away', [
      { label: 'Sleep tab', enabled: !tab?.isSleeping && open.length > 1, click: () => tabs.sleep(id) },
      { label: 'Archive tab', enabled: open.length > 1 && !tab?.pinned, click: () => actions.archiveTab(id) },
      {
        label: 'Snooze tab',
        enabled: open.length > 1 && !tab?.pinned && /^(https?|file):/i.test(tab?.url ?? ''),
        submenu: SNOOZE_CHOICES.filter((choice) => snoozeUntil(choice, Date.now()) !== null).map((choice) => ({ label: SNOOZE_LABELS[choice], click: () => actions.snoozeTab(id, choice) }))
      }
    ]),
    ...(web
      ? together('This page and site', [
          // For a page that's stuck in a way the page itself can't see: a new view, at the same place.
          { label: 'Restart page', enabled: !tab.isSleeping, click: () => tabs.restart(id) },
          {
            label: 'Reload every',
            submenu: [null, 1, 5, 15, 30].map((minutes) => ({
              label: minutes === null ? 'Off' : minutes === 1 ? 'Minute' : `${minutes} minutes`,
              type: 'radio' as const,
              checked: tabs.autoReloadOf(id) === minutes,
              click: () => tabs.setAutoReload(id, minutes)
            }))
          },
          { type: 'separator' },
          { label: actions.siteMuted(tab.url) ? 'Unmute site' : 'Mute site', click: () => actions.toggleSiteMute(id) },
          { label: 'Keep this site awake', type: 'checkbox', checked: actions.siteAwake(tab.url), click: () => actions.toggleSiteAwake(id) }
        ])
      : []),
    { type: 'separator' },
    ...together('With AI', [
      ...researchRows(tab, open, tabs),
      { type: 'separator' },
      { label: 'Organise tabs into groups', click: actions.organiseTabs },
      { label: 'Tidy tab titles', click: actions.tidyTitles },
      ...(open.some((other) => other.shortTitle) ? [{ label: 'Show full tab titles', click: actions.restoreTitles }] : []),
      { label: 'Clean up tabs', click: actions.cleanupTabs }
    ]),
    ...together('All tabs', [
      { label: 'New tab', accelerator: keyFor('new-tab'), registerAccelerator: false, click: () => tabs.create() },
      { label: 'Search tabs', accelerator: keyFor('search-tabs'), click: actions.searchTabs },
      { type: 'separator' },
      ...closedTabRows(tabs),
      ...closedGroupRows(actions),
      { type: 'separator' },
      { label: 'Copy links of all tabs', click: () => actions.copyTabLinks() },
      { label: 'Bookmark all tabs…', accelerator: keyFor('bookmark-all-tabs'), click: actions.bookmarkAllTabs },
      { label: 'Close duplicate tabs', click: actions.closeDuplicates }
    ]),
    { type: 'separator' },
    { label: 'Close', accelerator: keyFor('close-tab'), registerAccelerator: false, click: () => tabs.close(id) },
    // Pinned tabs stay when the others close, so only unpinned ones count.
    { label: 'Close other tabs', enabled: open.some((other) => other.id !== id && !other.pinned), click: () => {
        const mark = tabs.rememberedCount
        actions.closedMany(tabs.closeOthers(id), tabs.rememberedCount - mark)
      } },
    { label: actions.verticalTabs() ? 'Close tabs below' : 'Close tabs to the right', enabled: open.slice(open.findIndex((other) => other.id === id) + 1).some((other) => !other.pinned), click: () => {
        const mark = tabs.rememberedCount
        actions.closedMany(tabs.closeAfter(id), tabs.rememberedCount - mark)
      } }
  ])).popup({ ...named('This tab'), window })
}

/** For several tabs picked with Ctrl or Shift: what can be done to all of them at once. */
export function popupSelectionMenu(ids: TabId[], actions: BrowserActions, window: BaseWindow, done: () => void): void {
  const { tabs } = actions
  const { tabs: open, activeWorkspace, workspaces } = tabs.snapshot()
  const picked = open.filter((tab) => ids.includes(tab.id))
  if (picked.length === 0) return
  const count = `${picked.length} tabs`
  const readable = picked.filter((tab) => /^https?:/i.test(tab.url)).slice(0, MAX_MENTIONED_TABS)
  const unpinned = picked.filter((tab) => !tab.pinned).map((tab) => tab.id)
  const all = picked.map((tab) => tab.id)
  const then = (action: () => void) => () => {
    action()
    done()
  }
  Menu.buildFromTemplate([
    { label: `Add ${count} to a new group`, enabled: unpinned.length > 0, click: then(() => tabs.setGroup(unpinned, tabs.freshGroupName())) },
    ...(tabs.groupNames().length > 0 ? [{ label: 'Add to group', enabled: unpinned.length > 0, submenu: tabs.groupNames().map((name) => ({ label: literal(name), click: then(() => tabs.setGroup(unpinned, name)) })) }] : []),
    ...(workspaces.length > 1 ? [{ label: 'Move to workspace', submenu: workspaces.filter((one) => one.id !== activeWorkspace).map((one) => ({ label: literal(one.name), click: then(() => tabs.moveToWorkspace(all, one.id)) })) }] : []),
    { type: 'separator' },
    { label: `Ask AI about ${readable.length === picked.length ? 'these' : `the ${readable.length} web`} tabs`, enabled: readable.length > 0, click: then(() => tabs.create(`sc://assistant/?tabs=${readable.map((tab) => tab.id).join(',')}`)) },
    { label: 'Research them into one report', enabled: readable.length > 1, click: then(() => tabs.create(`sc://assistant/?preset=brief&tabs=${readable.map((tab) => tab.id).join(',')}`)) },
    { type: 'separator' },
    { label: picked.every((tab) => tab.pinned) ? `Unpin ${count}` : `Pin ${count}`, click: then(() => all.forEach((id) => tabs.setPinned(id, !picked.every((tab) => tab.pinned)))) },
    { label: picked.every((tab) => tab.muted) ? `Unmute ${count}` : `Mute ${count}`, click: then(() => all.forEach((id) => tabs.setMuted(id, !picked.every((tab) => tab.muted)))) },
    { label: `Reload ${count}`, click: then(() => all.forEach((id) => tabs.reload(id))) },
    { label: `Copy links of ${count}`, click: then(() => actions.copyTabLinks(all)) },
    { type: 'separator' },
    { label: `Close ${count}`, click: then(() => tabs.closeMany(all)) }
  ]).popup({ ...named(count), window })
}

type SnapshotTab = ReturnType<BrowserActions['tabs']['snapshot']>['tabs'][number]

/** One report from several pages: the assistant opens with them picked and the research brief chosen. */
function researchRows(tab: SnapshotTab | undefined, open: SnapshotTab[], tabs: BrowserActions['tabs']): MenuItemConstructorOptions[] {
  const readable = (other: SnapshotTab) => /^https?:/i.test(other.url)
  const report = (picked: SnapshotTab[]) => () => tabs.create(`sc://assistant/?preset=brief&tabs=${picked.slice(0, MAX_MENTIONED_TABS).map((other) => other.id).join(',')}`)
  const group = tab?.group ? open.filter((other) => other.group === tab.group && readable(other)) : []
  const all = open.filter(readable)
  return [
    ...(group.length > 1 ? [{ label: `Make a report from this group (${Math.min(group.length, MAX_MENTIONED_TABS)})`, click: report(group) }] : []),
    { label: all.length > MAX_MENTIONED_TABS ? `Make a report from the first ${MAX_MENTIONED_TABS} tabs` : 'Make a report from all tabs', enabled: all.length > 1, click: report(all) }
  ]
}

const MENU_TITLE = 48

/** Reopen closed tab, and beside it the last few to pick from once there's more than one. */
function closedTabRows(tabs: BrowserActions['tabs']): MenuItemConstructorOptions[] {
  const closed = tabs.recentlyClosed(10)
  const name = ({ title, url }: { title: string; url: string }) => {
    const text = title || url
    return text.length > MENU_TITLE ? `${text.slice(0, MENU_TITLE - 1)}…` : text
  }
  return [
    { label: 'Reopen closed tab', accelerator: keyFor('reopen-tab'), enabled: closed.length > 0, click: () => tabs.reopenClosed() },
    ...(closed.length > 1
      ? [{ label: 'Recently closed', submenu: closed.map((tab) => ({ label: literal(name(tab)), click: () => tabs.reopenClosedKey(tab.key) })) }]
      : [])
  ]
}

/** The address bar's right-click menu. Paste and go never runs a pasted script. */
export async function popupOmniboxMenu(actions: BrowserActions, window: BaseWindow, place: SearchPlace | null, onPasted: () => void): Promise<void> {
  const pasted = (await Promise.resolve(clipboard.readText())).trim().replace(/^javascript:/i, '').slice(0, 4096)
  const isSearch = !!pasted && (!!place || resolveOmniboxInput(pasted) === DEFAULT_SEARCH_ENGINE.template.replace('%s', encodeURIComponent(pasted)))
  const active = actions.tabs.active
  const go = () => {
    if (!active) return
    actions.openAddress(active.id, place ? searchAddress(place.template, pasted) : pasted)
    onPasted()
  }
  Menu.buildFromTemplate([
    { role: 'undo', label: 'Undo' },
    { role: 'redo', label: 'Redo' },
    { type: 'separator' },
    { role: 'cut', label: 'Cut' },
    { role: 'copy', label: 'Copy' },
    { role: 'paste', label: 'Paste', enabled: !!pasted },
    { label: isSearch ? 'Paste and search' : 'Paste and go', enabled: !!pasted && !!active, click: go },
    { type: 'separator' },
    { role: 'selectAll', label: 'Select all' }
  ]).popup({ ...named('Address bar'), window })
}

function closedGroupRows(actions: BrowserActions): MenuItemConstructorOptions[] {
  const groups = actions.closedGroups()
  if (groups.length === 0) return []
  return [
    {
      label: 'Reopen closed group',
      submenu: [
        ...groups.slice(0, 12).map((group) => ({ label: `${literal(group.name)}  (${group.tabs.length} ${group.tabs.length === 1 ? 'tab' : 'tabs'})`, click: () => actions.reopenGroup(group.id) })),
        { type: 'separator' as const },
        { label: 'All closed groups…', click: () => actions.openPage('archive') }
      ]
    }
  ]
}

interface BookmarkMenuHooks {
  repo: BookmarksRepo
  onChange: () => void
  actions: BrowserActions
  window: BaseWindow
  edit: (bookmark: Bookmark) => void
}

export function popupBookmarkMenu(bookmark: Bookmark, { repo, onChange, actions, window, edit }: BookmarkMenuHooks): void {
  const move = (groupId: number | null) => {
    repo.setGroup(bookmark.id, groupId)
    onChange()
  }
  const groups = repo.groups()
  Menu.buildFromTemplate([
    isJavascriptUrl(bookmark.url)
      ? { label: 'Run on this page', click: () => actions.tabs.active && actions.openAddress(actions.tabs.active.id, bookmark.url) }
      : { label: 'Open in new tab', click: () => actions.tabs.create(bookmark.url) },
    { label: 'Edit…', click: () => edit(bookmark) },
    { label: 'Copy address', click: () => clipboard.writeText(bookmark.url) },
    { type: 'separator' },
    {
      label: 'Move to folder',
      submenu: [
        { label: 'None', type: 'radio', checked: bookmark.groupId === null, click: () => move(null) },
        ...folderTree(groups).map(({ group, path }) => ({ label: literal(path), type: 'radio' as const, checked: bookmark.groupId === group.id, click: () => move(group.id) })),
        { type: 'separator' },
        { label: 'Manage folders…', click: () => actions.openPage('bookmarks') }
      ]
    },
    { type: 'separator' },
    {
      label: 'Delete',
      click: () => {
        repo.remove(bookmark.id)
        onChange()
      }
    }
  ]).popup({ ...named('This bookmark'), window })
}

/** Native menus can't draw every format, such as SVG, so some rows go without. */
function menuIcon(icon: string | null | undefined): NativeImage | undefined {
  const image = icon ? nativeImage.createFromDataURL(icon) : null
  return image && !image.isEmpty() ? image.resize({ width: 16, height: 16 }) : undefined
}

/** A folder's contents as menu rows: subfolders first, each opening to the side. */
function folderRows(id: number, bookmarks: Bookmark[], groups: BookmarkGroup[], open: (url: string) => void): MenuItemConstructorOptions[] {
  const rows: MenuItemConstructorOptions[] = [
    ...groups.filter((group) => group.parentId === id).map((group) => ({ label: literal(group.name), submenu: folderRows(group.id, bookmarks, groups, open) })),
    ...bookmarks.filter((bookmark) => bookmark.groupId === id).map((bookmark) => ({ label: literal(bookmark.title || bookmark.url), icon: menuIcon(bookmark.icon), click: () => open(bookmark.url) }))
  ]
  return rows.length > 0 ? rows : [{ label: 'Nothing here yet', enabled: false }]
}

/** A folder drops down from the bar. Native menus draw above pages. */
/** Gives 'rename' when that was picked: the name is changed where it's shown. */
export function popupBookmarkGroup(group: BookmarkGroup, hooks: BookmarkMenuHooks, open: (url: string) => void, x: number, y: number): Promise<'rename' | null> {
  const { repo, actions, window } = hooks
  const bookmarks = repo.list()
  // Scripts run on the open page, so opening a whole folder leaves them out.
  const items = bookmarks.filter((bookmark) => bookmark.groupId === group.id && !isJavascriptUrl(bookmark.url))
  return new Promise((resolve) => {
    let picked: 'rename' | null = null
    Menu.buildFromTemplate([
      ...folderRows(group.id, bookmarks, repo.groups(), open),
      ...(items.length > 1
        ? [{ type: 'separator' as const }, { label: `Open all ${items.length}`, click: () => items.forEach((bookmark) => actions.tabs.create(bookmark.url)) }]
        : []),
      { type: 'separator' },
      { label: 'Rename folder', click: () => (picked = 'rename') },
      { label: 'Manage folders…', click: () => actions.openPage('bookmarks') }
      // The callback can come before the click it's about.
    ]).popup({ ...named(`Folder ${group.name}`), window, x: Math.round(x), y: Math.round(y), callback: () => setTimeout(() => resolve(picked), 0) })
  })
}

/** What doesn't fit on the bookmarks bar. Folders open as submenus. */
export function popupBookmarkOverflow(items: BarItem[], hooks: BookmarkMenuHooks, open: (url: string) => void, x: number, y: number): void {
  const { repo, window } = hooks
  const bookmarks = repo.list()
  const groups = repo.groups()
  const template = items.flatMap(({ kind, id }): MenuItemConstructorOptions[] => {
    if (kind === 'bookmark') {
      const bookmark = bookmarks.find((b) => b.id === id)
      return bookmark ? [{ label: literal(bookmark.title || bookmark.url), icon: menuIcon(bookmark.icon), click: () => open(bookmark.url) }] : []
    }
    const group = groups.find((g) => g.id === id)
    return group ? [{ label: literal(group.name), submenu: folderRows(id, bookmarks, groups, open) }] : []
  })
  if (template.length > 0) Menu.buildFromTemplate(template).popup({ ...named('More bookmarks'), window, x: Math.round(x), y: Math.round(y) })
}

/** Where one search goes, under the magnifying glass. Picking the usual engine takes another pick back. */
export function popupSearchPlaces(actions: BrowserActions, window: BaseWindow, { engines, sites, usual, picked }: { engines: SearchPlace[]; sites: SearchPlace[]; usual: string; picked: string | null }, bookmarks: readonly Bookmark[], onPick: (id: string | null) => void, x: number, y: number): void {
  const row = ({ id, name, template }: SearchPlace) => ({ place: { mark: searchMark(template), icon: searchPlaceIcon(template, bookmarks), name }, label: literal(name), type: 'radio' as const, checked: id === (picked ?? usual), click: () => onPick(id === usual ? null : id) })
  Menu.buildFromTemplate([
    { label: 'Search this time with', enabled: false },
    ...engines.map(row),
    ...(sites.length > 0 ? [{ type: 'separator' as const }, ...sites.map(row)] : []),
    { type: 'separator' },
    { label: 'Search settings', click: () => actions.openPage('settings', 'search') }
  ]).popup({ ...named('Search this time with'), window, x: Math.round(x), y: Math.round(y) })
}

export function popupProfilesMenu(actions: BrowserActions, window: BaseWindow, x: number, y: number): void {
  const { current, names } = listProfiles()
  Menu.buildFromTemplate([
    ...names.map((name) => ({ label: literal(name), type: 'radio' as const, checked: name === current, click: () => name !== current && openProfile(name) })),
    { type: 'separator' },
    { label: 'Manage profiles…', click: () => actions.openPage('settings', 'data') }
  ]).popup({ ...named('Profiles'), window, x: Math.round(x), y: Math.round(y) })
}

export function popupAppMenu(actions: BrowserActions, bookmarksBarAlways: boolean, update: UpdateState, compact: boolean, window: BaseWindow, x: number, y: number): void {
  const { tabs } = actions
  const active = tabs.active
  const onActive = (action: (id: TabId) => void) => () => active && action(active.id)
  const updateRow: MenuItemConstructorOptions[] =
    update.phase === 'ready' || update.phase === 'manual'
      ? [{ label: update.phase === 'ready' ? `Restart to update to ${update.version}` : `Get version ${update.version}`, click: actions.installUpdate }, { type: 'separator' }]
      : []
  // A narrow toolbar hides these buttons, so they're here instead of squashed.
  const spareRows: MenuItemConstructorOptions[] = compact
    ? [
        { label: 'Bookmark this page', accelerator: keyFor('bookmark'), click: actions.toggleBookmark },
        { label: 'Passwords', accelerator: keyFor('passwords'), click: actions.passwordMenu },
        { label: 'Extensions', submenu: actions.extensionMenu() },
        { label: 'Profiles', click: () => actions.openPage('settings', 'data') },
        { type: 'separator' }
      ]
    : []
  const onPage = !!active && /^https?:/i.test(effectiveUrl(active.url))
  Menu.buildFromTemplate(withoutGreyed([
    ...updateRow,
    ...spareRows,
    { label: 'New tab', accelerator: keyFor('new-tab'), click: () => tabs.create() },
    { label: 'New window', accelerator: keyFor('new-window'), click: () => actions.openWindow() },
    { label: 'New private window', accelerator: keyFor('private-window'), click: actions.openPrivateWindow },
    { type: 'separator' },
    ...together('Tabs', [
      { label: 'Search tabs', accelerator: keyFor('search-tabs'), click: actions.searchTabs },
      ...closedTabRows(tabs),
      { type: 'separator' },
      { type: 'checkbox', label: 'Split view', checked: tabs.snapshot().splitIds.length > 0, enabled: tabs.snapshot().tabs.length > 1, click: () => tabs.toggleSplit() }
    ]),
    { label: 'History', accelerator: keyFor('history'), click: () => actions.openPage('history') },
    { label: 'Downloads', accelerator: keyFor('downloads'), click: () => actions.openPage('downloads') },
    {
      label: 'Bookmarks',
      submenu: [
        { label: 'All bookmarks', accelerator: keyFor('bookmarks'), click: () => actions.openPage('bookmarks') },
        { type: 'checkbox', label: 'Bookmarks bar', accelerator: keyFor('bookmarks-bar'), checked: bookmarksBarAlways, click: actions.toggleBookmarksBar },
        { label: 'Bookmark all tabs…', accelerator: keyFor('bookmark-all-tabs'), click: actions.bookmarkAllTabs }
      ]
    },
    {
      label: 'Library',
      submenu: [
        { label: 'Reading list', click: () => actions.openPage('reading') },
        { label: 'Highlights', click: () => actions.openPage('highlights') },
        { label: 'Watched pages', click: () => actions.openPage('watching') },
        { label: 'Archived and snoozed tabs', click: () => actions.openPage('archive') }
      ]
    },
    { type: 'separator' },
    {
      label: 'AI',
      submenu: [
        { label: 'Assistant', accelerator: keyFor('assistant'), click: actions.toggleAssistant },
        { label: 'Briefs', click: () => actions.openPage('briefs') },
        { label: 'Terra Code (beta)', click: () => actions.openCode() },
        { type: 'separator' },
        { label: 'AI setup', click: () => actions.openPage('ai') }
      ]
    },
    {
      label: 'Focus',
      submenu: [
        { label: 'Focus timer', click: () => actions.openPage('focus') },
        { label: 'Start or stop the timer', click: actions.toggleStudy },
        { label: 'Site blocker', click: () => actions.openPage('blocker') }
      ]
    },
    ...(actions.vpnInstalled() ? [{ label: 'VPN', click: () => actions.openPage('vpn') }] : []),
    { type: 'separator' },
    {
      label: `Zoom (${active?.zoomPercent ?? 100}%)`,
      submenu: [
        { label: 'Zoom in', accelerator: keyFor('zoom-in'), click: onActive((id) => tabs.zoomBy(id, 1)) },
        { label: 'Zoom out', accelerator: keyFor('zoom-out'), click: onActive((id) => tabs.zoomBy(id, -1)) },
        { label: 'Reset', accelerator: keyFor('zoom-reset'), click: onActive((id) => tabs.setZoom(id, actions.defaultZoom())) },
        { type: 'separator' },
        { label: 'Full screen', accelerator: keyFor('fullscreen'), click: actions.toggleFullscreen }
      ]
    },
    { label: 'Find in page…', accelerator: keyFor('find'), click: actions.openFind },
    ...together('This page', [
      { label: 'Print…', accelerator: keyFor('print'), click: onActive((id) => tabs.print(id)) },
      { label: 'Screenshot', accelerator: keyFor('screenshot'), click: actions.screenshot },
      { label: 'Screenshot and mark up…', click: actions.screenshotMarkup },
      { type: 'separator' },
      { label: 'Reader view', accelerator: keyFor('reader'), click: actions.toggleReader },
      { label: 'Translate page', enabled: onPage, submenu: translateRows(actions) },
      { type: 'separator' },
      { label: 'Install this site as an app…', enabled: onPage, click: actions.installApp },
      { label: 'View page source', accelerator: keyFor('view-source'), enabled: !!active && /^(https?|file):/i.test(effectiveUrl(active.url)), click: actions.viewSource }
    ]),
    {
      label: 'More tools',
      submenu: [
        { label: 'Command palette', accelerator: keyFor('palette'), click: actions.togglePalette },
        { label: 'Open file…', accelerator: keyFor('open-file'), click: actions.openFile },
        { label: 'Notifications', submenu: actions.notificationRows() },
        { type: 'checkbox', label: 'Performance Mode', checked: actions.performanceMode.enabled(), click: actions.performanceMode.toggle },
        { type: 'separator' },
        { label: 'scTerminal', accelerator: keyFor('terminal'), registerAccelerator: false, click: () => actions.openPage('terminal') },
        { label: 'Task Manager', accelerator: keyFor('task-manager'), click: () => actions.openPage('tasks') },
        { label: 'Developer tools', accelerator: keyFor('devtools'), click: onActive((id) => tabs.toggleDevTools(id)) }
      ]
    },
    { type: 'separator' },
    { label: 'Design', click: () => actions.openPage('design') },
    { label: 'Settings', accelerator: keyFor('settings'), click: () => actions.openPage('settings') },
    { label: 'Quit', accelerator: keyFor('quit'), click: actions.quit }
  ])).popup({ ...named('More'), window, x: Math.round(x), y: Math.round(y) })
}
