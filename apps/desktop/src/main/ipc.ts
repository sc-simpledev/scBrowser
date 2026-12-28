import { clipboard, Menu, screen, type BaseWindow, type WebContents } from 'electron'
import { tweakSite } from './ai/siteTweak'
import { TAB_GROUP_COLOURS, TAB_GROUP_COLOUR_NAMES, type TabGroupColour, MAX_TWEAK_REQUEST, READER_CHOICES, SNOOZE_CHOICES, SNOOZE_LABELS, snoozeUntil, isCoderEffort, isCoworkOutputs, MAX_SAVED_THINKING, MAX_MODEL_NAME, type ReaderStyle } from '@scbrowser/shared'
import { keyFor } from './shortcuts'
import { menuFromKeys, named } from './themedMenus'
import {
  chatPermission,
  engineById,
  isCitationSource,
  isPlan,
  isBookmarkDrop,
  isBookmarkPlace,
  isCitationTarget,
  isChatImage,
  isChatSiteId,
  isListView,
  isOmniboxScope,
  isSearchPlaceId,
  isSiteShade,
  placeEngine,
  searchPlaceById,
  searchPlaces,
  LIST_COMMAND_CHANNELS,
  LIST_LEAVES,
  MAX_ADDRESS_CHARS,
  MAX_CHAT_IMAGES,
  MAX_MENTIONED_TABS,
  MAX_SUGGESTIONS,
  type AssistantMessage,
  type AssistantRequest,
  type BarItem,
  type BriefSummary,
  type StudySummary,
  type Bookmark,
  type BookmarkDrop,
  type BookmarkPlace,
  type ChromeCommands,
  type CommandChannel,
  type ChatSiteId,
  type ListView,
  type OverlayState,
  type PageRect,
  type SavedTurn,
  type Settings,
  type SidebarSlide,
  type SidebarToday,
  type SiteShade,
  type Suggestion,
  type VpnSummary
} from '@scbrowser/shared'
import type { BrowserActions } from './actions'
import type { AiService } from './ai/service'
import type { AiStore } from './ai/store'
import { readFlags } from './flags'
import { route, unroute } from './ipcRouter'
import { saveChatMarkdown, saveNote } from './chatExport'
import type { PasswordVault } from './passwords/passwords'
import { isPrivate } from './private'
import { isReportSave, saveReport } from './reports/reportExport'
import type { ExtensionManager } from './extensions/extensions'
import { popupAppMenu, popupOmniboxMenu, popupBookmarkGroup, popupBookmarkMenu, popupBookmarkOverflow, popupProfilesMenu, popupSelectionMenu, popupTabMenu, popupSearchPlaces } from './menus'
import { fetchSearchSuggestions } from './omnibox/searchSuggestions'
import type { Overlay } from './overlay'
import type { PrivacyService } from './privacy/service'
import type { UpdateService } from './system/updater'
import type { SettingsStore } from './settings'
import type { BookmarksRepo } from './storage/bookmarks'
import type { ChatsRepo } from './storage/chats'
import type { KeyValueRepo } from './storage/kv'
import type { CoworkFiles } from './ai/coworkFiles'
import { forgetChat, listedChats } from './savedChats'
import type { HistoryRepo } from './storage/history'
import type { TabManager } from './tabs/TabManager'
import { openReadingItem, type ReadingList } from './readingList'
import { useVpnForAi, type VpnService } from './vpn/vpn'
import { chatSiteUrl, type SidebarSites } from './sidebarSites'

type Handlers = { [C in CommandChannel]: (...args: Parameters<ChromeCommands[C]>) => ReturnType<ChromeCommands[C]> | Promise<ReturnType<ChromeCommands[C]>> }
type Validators = { [C in CommandChannel]: (args: unknown[]) => args is Parameters<ChromeCommands[C]> }

/** As far back as the new sidebar's History goes at once; words find what's older. */
const SIDEBAR_HISTORY_ROWS = 60

const isId = (value: unknown): value is number => Number.isInteger(value)
const isRect = (value: unknown): value is PageRect =>
  typeof value === 'object' &&
  value !== null &&
  ['x', 'y', 'width', 'height'].every((k) => Number.isFinite((value as Record<string, unknown>)[k]))

const isSlide = (value: unknown): value is SidebarSlide =>
  typeof value === 'object' && value !== null && Number.isFinite((value as SidebarSlide).edge) && typeof (value as SidebarSlide).over === 'boolean'

/** Where the interface left room for a native view, in whole pixels. */
const wholeRect = ({ x, y, width, height }: PageRect): PageRect => ({ x: Math.round(x), y: Math.round(y), width: Math.max(0, Math.round(width)), height: Math.max(0, Math.round(height)) })

const noArgs = (args: unknown[]): args is [] => args.length === 0
const idArg = (args: unknown[]): args is [number] => args.length === 1 && isId(args[0])
const queryArg = (args: unknown[]): args is [string] =>
  args.length === 1 && typeof args[0] === 'string' && args[0].length <= 2048

const isShortString = (value: unknown, max = 8192): value is string => typeof value === 'string' && value.length <= max
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isSuggestion = (value: unknown): value is Suggestion => {
  if (!record(value) || !record(value.action)) return false
  const { action } = value
  const validAction =
    (action.type === 'navigate' && isShortString(action.url)) || (action.type === 'switch-tab' && isId(action.tabId)) ||
    ((action.type === 'ask' || action.type === 'ask-page' || action.type === 'copy' || action.type === 'fill') && isShortString(action.text)) ||
    (action.type === 'scope' && isOmniboxScope(action.scope))
  return validAction && isShortString(value.id) && isShortString(value.kind, 32) && isShortString(value.title) &&
    (value.detail === undefined || isShortString(value.detail)) &&
    (value.icon === undefined || (isShortString(value.icon, MAX_ICON_CHARS) && value.icon.startsWith('data:image/')))
}

const MAX_CONVERSATION_CHARS = 2_000_000
/**
 * A chat's messages, at most. It was 500, and a chat that grew past it quietly stopped saving and answering;
 * the total below bounds what one message can carry instead, far past any model's context.
 */
const MAX_CHAT_TURNS = 2000
const MAX_CHAT_TOTAL_CHARS = 20_000_000
const withinChat = (items: unknown[]) =>
  items.length <= MAX_CHAT_TURNS && items.reduce((sum: number, item) => sum + (record(item) && typeof item.content === 'string' ? item.content.length : 0), 0) <= MAX_CHAT_TOTAL_CHARS
/** Sources one reply can have: every tab sent with it, and what a web search adds. Too few here and the whole chat stopped saving. */
const MAX_TURN_SOURCES = 40
/** Saved site icons are small; this only keeps a runaway one out. */
const MAX_ICON_CHARS = 200_000

export const isAssistantRequest = (value: unknown): value is AssistantRequest => {
  if (!record(value) || !Array.isArray(value.messages) || value.messages.length === 0 || !withinChat(value.messages)) return false
  const messagesOk = value.messages.every(
    (m: unknown) =>
      record(m) &&
      (m.role === 'user' || m.role === 'assistant') &&
      isShortString(m.content, MAX_CONVERSATION_CHARS) &&
      (m.images === undefined || (m.role === 'user' && Array.isArray(m.images) && m.images.every(isChatImage)))
  )
  const pictures = value.messages.reduce((count: number, m: Record<string, unknown>) => count + (Array.isArray(m.images) ? m.images.length : 0), 0)
  const valid =
    messagesOk &&
    pictures <= MAX_CHAT_IMAGES &&
    (value.tabId === null || isId(value.tabId)) &&
    Array.isArray(value.extraTabIds) &&
    value.extraTabIds.length <= MAX_MENTIONED_TABS &&
    value.extraTabIds.every(isId) &&
    typeof value.includePage === 'boolean' &&
    (value.webSearch === undefined || typeof value.webSearch === 'boolean') &&
    (value.projectId === undefined || isShortString(value.projectId, 64)) &&
    (value.effort === undefined || isCoderEffort(value.effort)) &&
    (value.notices === undefined || typeof value.notices === 'boolean') &&
    (value.folderId === undefined || isShortString(value.folderId, 64)) &&
    (value.temporary === undefined || typeof value.temporary === 'boolean') &&
    (value.model === undefined || (record(value.model) && isShortString(value.model.providerId, 64) && isShortString(value.model.model, 200) && value.model.model.trim() !== '')) &&
    (value.selection === null || isShortString(value.selection, MAX_CONVERSATION_CHARS))
  // A permission it doesn't know, from an older page or anything else, is read as Ask first.
  if (valid) value.permission = chatPermission(value.permission)
  return valid
}

export const isTurns = (value: unknown): value is SavedTurn[] =>
  Array.isArray(value) &&
  withinChat(value) &&
  value.every(
    (t: unknown) =>
      record(t) &&
      (t.role === 'user' || t.role === 'assistant') &&
      isShortString(t.content, MAX_CONVERSATION_CHARS) &&
      (t.pageTitle === undefined || isShortString(t.pageTitle, 2048)) &&
      (t.source === undefined || ['page', 'transcript', 'pdf'].includes(t.source as string)) &&
      (t.truncated === undefined || typeof t.truncated === 'boolean') &&
      (t.sources === undefined || (Array.isArray(t.sources) && t.sources.length <= MAX_TURN_SOURCES && t.sources.every((source: unknown) => isCitationSource(source)))) &&
      (t.plan === undefined || isPlan(t.plan)) &&
      (t.thinking === undefined || isShortString(t.thinking, MAX_SAVED_THINKING)) &&
      (t.pictures === undefined || (Number.isInteger(t.pictures) && (t.pictures as number) > 0 && (t.pictures as number) <= MAX_CHAT_IMAGES)) &&
      (t.outputs === undefined || isCoworkOutputs(t.outputs)) &&
      (t.model === undefined || isShortString(t.model, MAX_MODEL_NAME))
  )

const chatIdArg = (args: unknown[]): args is [string] => args.length === 1 && isShortString(args[0], 64)

const isAnswer = (value: unknown): boolean =>
  record(value) &&
  isShortString(value.question, 4000) &&
  isShortString(value.text, MAX_CONVERSATION_CHARS) &&
  typeof value.streaming === 'boolean' &&
  typeof value.canContinue === 'boolean' &&
  (value.error === null || isShortString(value.error, 2000))

const isOverlayState = (value: unknown): value is OverlayState => {
  if (!record(value)) return false
  const { omnibox, tooltip } = value
  const omniboxOk =
    omnibox === null ||
    (record(omnibox) &&
      isRect(omnibox.anchor) &&
      (omnibox.answer === null || isAnswer(omnibox.answer)) &&
      Number.isInteger(omnibox.selectedIndex) &&
      (omnibox.query === undefined || isShortString(omnibox.query, 4096)) &&
      Array.isArray(omnibox.suggestions) &&
      omnibox.suggestions.length <= MAX_SUGGESTIONS &&
      omnibox.suggestions.every(isSuggestion))
  const tooltipOk =
    tooltip === null ||
    (record(tooltip) &&
      isRect(tooltip.anchor) &&
      isShortString(tooltip.label, 600) &&
      (tooltip.shortcut === undefined || isShortString(tooltip.shortcut, 40)) &&
      (tooltip.detail === undefined || isShortString(tooltip.detail, 200)) &&
      (tooltip.placement === undefined || ['below', 'above', 'right'].includes(tooltip.placement as string)) &&
      (tooltip.wrap === undefined || typeof tooltip.wrap === 'boolean'))
  return omniboxOk && tooltipOk
}

const validators: Validators = {
  'tabs:create': (args): args is [string?] => args.length === 0 || (args.length === 1 && typeof args[0] === 'string'),
  'tabs:close': idArg,
  'tabs:activate': idArg,
  'tabs:navigate': (args): args is [number, string] =>
    args.length === 2 && isId(args[0]) && isShortString(args[1], MAX_ADDRESS_CHARS),
  'tabs:back': idArg,
  'tabs:forward': idArg,
  'tabs:reload': idArg,
  'tabs:restart': idArg,
  'tabs:stop': idArg,
  'tabs:snapshot': noArgs,
  'layout:page-rect': (args): args is [PageRect] => args.length === 1 && isRect(args[0]),
  'layout:sidebar-slide': (args): args is [SidebarSlide | null] => args.length === 1 && (args[0] === null || isSlide(args[0])),
  'history:search': queryArg,
  'history:recent': queryArg,
  'sidebar:today': noArgs,
  'sidebar:bring-back': (args): args is [string] => args.length === 1 && typeof args[0] === 'string' && /^(closed|snoozed):[\w-]{1,64}$/.test(args[0]),
  'reading:list': noArgs,
  'reading:open': chatIdArg,
  'reading:set-read': (args): args is [string, boolean] => args.length === 2 && isShortString(args[0], 64) && typeof args[1] === 'boolean',
  'reading:remove': chatIdArg,
  'reading:add-tab': idArg,
  'search:suggestions': (args): args is [string, string?] => queryArg(args.slice(0, 1)) && (args.length === 1 || (args.length === 2 && isSearchPlaceId(args[1]))),
  'omnibox:places-menu': (args): args is [string | null, number, number] => args.length === 3 && (args[0] === null || isSearchPlaceId(args[0])) && Number.isFinite(args[1]) && Number.isFinite(args[2]),
  'omnibox:copy': (args): args is [string] => args.length === 1 && isShortString(args[0], 200),
  'overlay:set': (args): args is [OverlayState] => args.length === 1 && isOverlayState(args[0]),
  'tabs:move': (args): args is [number, number] => args.length === 2 && isId(args[0]) && isId(args[1]),
  'tabs:mute': (args): args is [number, boolean] => args.length === 2 && isId(args[0]) && typeof args[1] === 'boolean',
  'tabs:search': noArgs,
  'tabs:open-in-browser': noArgs,
  'tabs:devtools-close': (args): args is [] => args.length === 0,
  'tabs:devtools-width': (args): args is [number] => args.length === 1 && typeof args[0] === 'number' && Number.isFinite(args[0]),
  'browser:new-window': noArgs,
  'tabs:split-toggle': noArgs,
  'tabs:split-ratio': (args): args is [number] => args.length === 1 && typeof args[0] === 'number' && Number.isFinite(args[0]),
  'tabs:split-swap': noArgs,
  'tabs:split-with': (args): args is [number, 'left' | 'right', number | null] => args.length === 3 && isId(args[0]) && (args[1] === 'left' || args[1] === 'right') && (args[2] === null || isId(args[2])),
  'tabs:memory': idArg,
  'tabs:preview': idArg,
  'popups:menu': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'tabs:home': noArgs,
  'reader:menu': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'tabs:capture': noArgs,
  'omnibox:context-menu': (args): args is [string?] => args.length === 0 || (args.length === 1 && isSearchPlaceId(args[0])),
  'omnibox:refocus': noArgs,
  'page:focus': noArgs,
  'history:forget': (args): args is [string] => args.length === 1 && isShortString(args[0], MAX_ADDRESS_CHARS),
  'tabs:split-link': noArgs,
  'tabs:split-keep': (args): args is [number] => args.length === 1 && Number.isInteger(args[0]),
  'tabs:context-menu': idArg,
  'tabs:selection-menu': (args): args is [number[]] => args.length === 1 && Array.isArray(args[0]) && args[0].length >= 1 && args[0].length <= 500 && args[0].every(isId),
  'tabs:sleep': idArg,
  'tabs:group-with': (args): args is [number, number] => args.length === 2 && isId(args[0]) && isId(args[1]),
  'tabs:set-group': (args): args is [number, string | null] => args.length === 2 && isId(args[0]) && (args[1] === null || isShortString(args[1], 60)),
  'tabs:create-in-group': (args): args is [string] => args.length === 1 && isShortString(args[0], 60),
  'tabs:pin': (args): args is [number, boolean] => args.length === 2 && isId(args[0]) && typeof args[1] === 'boolean',
  'tabs:to-workspace': (args): args is [number, string] => args.length === 2 && isId(args[0]) && isShortString(args[1], 64),
  'tabs:rename-group': (args): args is [string, string] => args.length === 2 && isShortString(args[0], 60) && isShortString(args[1], 60),
  'tabs:group-menu': (args): args is [string] => args.length === 1 && isShortString(args[0], 60),
  'tabs:open-in-background': (args): args is [string] =>
    args.length === 1 && isShortString(args[0], MAX_ADDRESS_CHARS) && /^https?:/i.test(args[0]),
  'bookmarks:list': noArgs,
  'bookmarks:toggle': (args): args is [string, string] =>
    args.length === 2 && isShortString(args[0], MAX_ADDRESS_CHARS) && isShortString(args[1], 1024),
  'bookmarks:context-menu': idArg,
  'bookmarks:groups': noArgs,
  'vpn:summary': noArgs,
  'vpn:use-default': noArgs,
  'browser:is-private': noArgs,
  'passwords:summary': noArgs,
  'flags:get': noArgs,
  'passwords:menu': (args): args is [number, number] => args.length === 2 && typeof args[0] === 'number' && typeof args[1] === 'number',
  'layout:resizing': (args): args is [boolean] => args.length === 1 && typeof args[0] === 'boolean',
  'window:controls': (args): args is [boolean] => args.length === 1 && typeof args[0] === 'boolean',
  'window:site-colour': noArgs,
  'window:site-shade': (args): args is [SiteShade | null] => args.length === 1 && (args[0] === null || isSiteShade(args[0])),
  'window:frame': (args): args is [string, string, boolean] => args.length === 3 && [args[0], args[1]].every((colour) => typeof colour === 'string' && /^#[0-9a-f]{6}$/.test(colour)) && typeof args[2] === 'boolean',
  'window:pointer': noArgs,
  'window:menu-at': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'window:control': (args): args is ['minimize' | 'maximize' | 'close'] => args.length === 1 && (args[0] === 'minimize' || args[0] === 'maximize' || args[0] === 'close'),
  'extensions:summary': noArgs,
  'extensions:menu': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'extensions:anchor': (args): args is [PageRect] => args.length === 1 && isRect(args[0]),
  'extensions:open': (args): args is [string] => args.length === 1 && isShortString(args[0], 64),
  'extensions:panel-state': noArgs,
  'extensions:panel-rect': (args): args is [PageRect] => args.length === 1 && isRect(args[0]),
  'extensions:panel-toggle': (args): args is [string] => args.length === 1 && isShortString(args[0], 64),
  'extensions:panel-close': noArgs,
  'vpn:menu': (args): args is [number, number] => args.length === 2 && typeof args[0] === 'number' && typeof args[1] === 'number',
  'bookmarks:drop': (args): args is [BookmarkDrop, BookmarkPlace] => args.length === 2 && isBookmarkDrop(args[0]) && isBookmarkPlace(args[1]),
  'bookmarks:rename-group': (args): args is [number, string] => args.length === 2 && isId(args[0]) && isShortString(args[1], 80) && args[1].trim() !== '',
  'bookmarks:group-menu': (args): args is [number, number, number] => args.length === 3 && isId(args[0]) && typeof args[1] === 'number' && typeof args[2] === 'number',
  'bookmarks:edit-page': (args): args is [string, string] => args.length === 2 && isShortString(args[0], MAX_ADDRESS_CHARS) && isShortString(args[1]),
  'settings:get': noArgs,
  'settings:set': (args): args is [Partial<Settings>] => args.length === 1 && record(args[0]),
  'find:query': (args): args is [string, { forward: boolean; findNext: boolean; matchCase?: boolean }] =>
    args.length === 2 &&
    isShortString(args[0], 1024) &&
    record(args[1]) &&
    typeof args[1].forward === 'boolean' &&
    typeof args[1].findNext === 'boolean' &&
    (args[1].matchCase === undefined || typeof args[1].matchCase === 'boolean'),
  'find:stop': noArgs,
  'zoom:reset': noArgs,
  'menu:open': (args): args is [number, number, boolean] =>
    args.length === 3 && Number.isFinite(args[0]) && Number.isFinite(args[1]) && typeof args[2] === 'boolean',
  'downloads:open-page': noArgs,
  'ai:status': noArgs,
  'ai:send': (args): args is [string, AssistantRequest] =>
    args.length === 2 && isShortString(args[0], 64) && isAssistantRequest(args[1]),
  'ai:cancel': (args): args is [string] => args.length === 1 && isShortString(args[0], 64),
  'ai:set-site': (args): args is [string, boolean] =>
    args.length === 2 && isShortString(args[0], 512) && typeof args[1] === 'boolean',
  'ai:open-settings': noArgs,
  'ai:enable-hosted': noArgs,
  'ai:open-assistant': (args): args is [string] => args.length === 1 && isShortString(args[0]),
  'ai:open-chat': chatIdArg,
  'ai:agent-start': (args): args is [string, string, number] =>
    args.length === 3 && isShortString(args[0], 64) && isShortString(args[1], 4000) && isId(args[2]),
  'ai:agent-answer': (args): args is [string, boolean, boolean?] => (args.length === 2 || (args.length === 3 && typeof args[2] === 'boolean')) && isShortString(args[0], 64) && typeof args[1] === 'boolean',
  'tabs:organise': noArgs,
  'chats:list': noArgs,
  'chats:get': chatIdArg,
  'chats:save': (args): args is [string, SavedTurn[]] =>
    args.length === 2 && isShortString(args[0], 64) && isTurns(args[1]),
  'chats:delete': chatIdArg,
  'report:save': isReportSave,
  'privacy:toggle-site': (args): args is [string] => args.length === 1 && isShortString(args[0], 512),
  'reader:toggle': noArgs,
  'coder:open-github': noArgs,
  'lists:toggle': (args): args is [ListView, PageRect] => args.length === 2 && isListView(args[0]) && isRect(args[1]),
  'downloads:panel': (args): args is [{ x: number; y: number; width: number; height: number }, boolean] =>
    args.length === 2 && typeof args[1] === 'boolean' && !!args[0] && typeof args[0] === 'object' && ['x', 'y', 'width', 'height'].every((key) => Number.isFinite((args[0] as Record<string, unknown>)[key])),
  'permissions:show-quiet': (args): args is [number] => args.length === 1 && isId(args[0]),
  'tabs:cleanup': noArgs,
  'workspaces:menu': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'workspaces:switch': (args): args is [string] => args.length === 1 && isShortString(args[0], 64),
  'site:controls': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'site:tweak': (args): args is [number, string] => args.length === 2 && isId(args[0]) && typeof args[1] === 'string' && args[1].length <= MAX_TWEAK_REQUEST,
  'workspaces:edit': (args): args is [string | null, number, number, boolean?] =>
    (args.length === 3 || (args.length === 4 && typeof args[3] === 'boolean')) && (args[0] === null || isShortString(args[0], 64)) && Number.isFinite(args[1]) && Number.isFinite(args[2]),
  'updates:state': noArgs,
  'updates:install': noArgs,
  'updates:seen': noArgs,
  'briefs:summary': noArgs,
  'briefs:open': noArgs,
  'briefs:dismiss': noArgs,
  'study:summary': noArgs,
  'study:open': noArgs,
  'study:toggle': noArgs,
  'study:menu': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'bookmarks:overflow-menu': (args): args is [BarItem[], number, number] =>
    args.length === 3 &&
    Array.isArray(args[0]) &&
    args[0].length <= 10_000 &&
    args[0].every((item: BarItem) => record(item) && (item.kind === 'bookmark' || item.kind === 'group') && isId(item.id)) &&
    Number.isFinite(args[1]) &&
    Number.isFinite(args[2]),
  'profiles:menu': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'ai:open-source': (args): args is [{ tabId: number | null; url: string }, { quote: string | null; seconds: number | null }] => args.length === 2 && isCitationSource(args[0]) && isCitationTarget(args[1]),
  'assistant-site:open': (args): args is [ChatSiteId] => args.length === 1 && isChatSiteId(args[0]),
  'assistant-site:hide': (args): args is [boolean] => args.length === 1 && typeof args[0] === 'boolean',
  'assistant-site:rect': (args): args is [PageRect] => args.length === 1 && isRect(args[0]),
  'assistant-site:state': noArgs,
  'assistant-site:action': (args): args is ['back' | 'reload' | 'open-tab'] => args.length === 1 && ['back', 'reload', 'open-tab'].includes(args[0] as string),
  'assistant-site:menu': (args): args is [number, number] => args.length === 2 && args.every(Number.isFinite),
  'sidebar-sites:toggle': (args): args is [string] => args.length === 1 && isShortString(args[0], 2048),
  'sidebar-sites:rect': (args): args is [PageRect] => args.length === 1 && isRect(args[0]),
  'sidebar-sites:state': noArgs,
  'sidebar-sites:action': (args): args is ['back' | 'reload' | 'open-tab' | 'close'] => args.length === 1 && ['back', 'reload', 'open-tab', 'close'].includes(args[0] as string),
  'sidebar-sites:add-current': noArgs,
  'sidebar-sites:menu': (args): args is [string, number, number] => args.length === 3 && isShortString(args[0], 2048) && Number.isFinite(args[1]) && Number.isFinite(args[2]),
  'chats:export': (args): args is [SavedTurn[]] => args.length === 1 && isTurns(args[0]),
  'ai:compact': (args): args is [AssistantMessage[]] => args.length === 1 && isTurns(args[0]) && args[0].length > 0,
  'notes:save': (args): args is [string, string] => args.length === 2 && isShortString(args[0], 2_000_000) && isShortString(args[1], 500),
  'ai:voice': (args): args is [] => args.length === 0,
  'ai:transcribe': (args): args is [string] => args.length === 1 && isShortString(args[0], 17_000_000) && /^[A-Za-z0-9+/=]*$/.test(args[0].slice(0, 200)),
  'memory:add': (args): args is [string] => args.length === 1 && isShortString(args[0], 500),
  'ai:style-menu': (args): args is [number, number] => args.length === 2 && Number.isFinite(args[0]) && Number.isFinite(args[1]),
  'media:action': (args): args is [number, 'toggle' | 'pip' | 'focus'] => args.length === 2 && isId(args[0]) && ['toggle', 'pip', 'focus'].includes(args[1] as string),
  'media:menu': (args): args is [number, number, number] => args.length === 3 && isId(args[0]) && Number.isFinite(args[1]) && Number.isFinite(args[2])
}

interface IpcServices {
  window: BaseWindow
  tabs: TabManager
  history: HistoryRepo
  bookmarks: BookmarksRepo
  settings: SettingsStore
  overlay: Overlay
  actions: BrowserActions
  onBookmarksChanged: () => void
  /** `fromBar` also offers the address. */
  editBookmark: (bookmark: Bookmark, fromBar: boolean) => void
  vpn: VpnService
  openVpnMenu: (x: number, y: number) => void
  openPasswordMenu: (x?: number, y?: number) => void
  extensions: ExtensionManager
  passwords: PasswordVault
  updates: UpdateService
  editWorkspace: (id: string | null, x: number, y: number, above?: boolean) => void
  workspacesMenu: (x: number, y: number) => void
  /** Tabs that can come back, for the new sidebar. */
  putAway: { today: () => SidebarToday; bringBack: (key: string) => void }
  /** None in a private window. */
  readingList: ReadingList | null
  openSiteControls: (x: number, y: number) => void
  aiStore: AiStore
  ai: AiService
  chats: ChatsRepo
  privacy: PrivacyService
  core: { vpnSummary: () => VpnSummary; openSource: (source: { tabId: number | null; url: string }, target: { quote: string | null; seconds: number | null }) => void; briefs: { summary: () => BriefSummary; markSeen: (id: string | null) => void } | null; study: { summary: () => StudySummary } | null; onboarding: { mark: (id: 'assistant') => void }; services: { kv: KeyValueRepo }; cowork: CoworkFiles | null }
  /** A chat site in the assistant's place, and the menu that picks it. */
  chatSites: { panel: SidebarSites; menu: (x: number, y: number) => void; /** The keys go to the browser's own page. */ focusPanel: () => void }
  sidebar: { sites: SidebarSites; addCurrent: () => void; menu: (url: string, x: number, y: number) => void }
}

/**
 * Registers the chrome UI command handlers. Only the chrome UI's own WebContents may call
 * them, and every argument list is validated before it reaches the TabManager.
 */
export function registerIpc(chromeUi: WebContents, services: IpcServices): () => void {
  const { passwords, openPasswordMenu, window, tabs, history, bookmarks, settings, overlay, actions, onBookmarksChanged, editBookmark, aiStore, ai, chats, privacy, vpn, openVpnMenu, updates, editWorkspace, workspacesMenu, putAway, readingList, openSiteControls, extensions, sidebar, chatSites, core } = services
  const menuHooks = { repo: bookmarks, onChange: onBookmarksChanged, actions, window, edit: (bookmark: Bookmark) => editBookmark(bookmark, true) }

  const handlers: Handlers = {
    'tabs:create': (url) => tabs.create(url),
    'tabs:close': (id) => {
      const closing = tabs.snapshot().tabs.find((tab) => tab.id === id)
      const reopen = tabs.closeForUndo(id)
      if (closing && reopen) actions.closedWithMouse(closing.title, reopen)
    },
    'tabs:activate': (id) => tabs.activate(id),
    'tabs:navigate': (id, input) => actions.openAddress(id, input),
    'tabs:back': (id) => tabs.back(id),
    'tabs:forward': (id) => tabs.forward(id),
    'tabs:reload': (id) => tabs.reload(id),
    'tabs:restart': (id) => tabs.restart(id),
    'tabs:stop': (id) => tabs.stop(id),
    'tabs:snapshot': () => tabs.snapshot(),
    'layout:page-rect': (rect) =>
      tabs.setPageRect({
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.max(0, Math.round(rect.width)),
        height: Math.max(0, Math.round(rect.height))
      }),
    'layout:sidebar-slide': (slide) => tabs.setSidebarSlide(slide && { edge: Math.round(slide.edge), over: slide.over }),
    'history:search': (query) => history.search(query),
    'history:recent': (query) => history.list(query, SIDEBAR_HISTORY_ROWS, 0),
    'sidebar:today': () => putAway.today(),
    'sidebar:bring-back': (key) => putAway.bringBack(key),
    'reading:list': () => readingList?.list() ?? [],
    'reading:open': (id) => openReadingItem(readingList, tabs, id),
    'reading:set-read': (id, read) => readingList?.patch(id, { readAt: read ? Date.now() : null }),
    'reading:remove': (id) => readingList?.remove(id),
    'reading:add-tab': (id) => actions.readTabLater(id),
    'search:suggestions': async (query, place) => {
      const { searchSuggestions, searchEngine } = settings.get()
      const engine = place ? placeEngine(place) : engineById(searchEngine)
      return searchSuggestions && engine ? fetchSearchSuggestions(query, engine) : []
    },
    'omnibox:places-menu': (picked, x, y) => {
      const { searchEngine, searchKeywords } = settings.get()
      const pick = (id: string | null) => {
        if (chromeUi.isDestroyed()) return
        chromeUi.focus()
        chromeUi.send('omnibox:place', id)
      }
      popupSearchPlaces(actions, window, { ...searchPlaces(searchKeywords), usual: `engine:${searchEngine}`, picked }, bookmarks.list(), pick, x, y)
    },
    'omnibox:copy': (text) => clipboard.writeText(text),
    'overlay:set': (state) => overlay.set(state),
    'tabs:move': (id, index) => tabs.move(id, index),
    'tabs:mute': (id, muted) => tabs.setMuted(id, muted),
    'tabs:search': () => actions.searchTabs(),
    'tabs:open-in-browser': () => actions.openInBrowser(),
    'tabs:devtools-width': (width) => tabs.setDevToolsWidth(width),
    'tabs:devtools-close': () => tabs.closeShownDevTools(),
    'browser:new-window': () => actions.openWindow(),
    'tabs:split-toggle': () => tabs.toggleSplit(),
    'tabs:split-ratio': (ratio) => tabs.setSplitRatio(ratio),
    'tabs:split-swap': () => tabs.swapSplit(),
    'tabs:split-with': (id, side, beside) => tabs.splitWith(id, side, beside),
    'tabs:memory': async (id) => tabs.memoryOf(id),
    'tabs:preview': (id) => tabs.preview(id),
    'popups:menu': (x, y) => actions.popupsMenu(x, y),
    'tabs:home': () => actions.goHome(),
    'reader:menu': (x, y) => {
      const style = settings.get().readerStyle
      const pick = <K extends keyof ReaderStyle>(key: K, title: string) => ({
        label: title,
        submenu: (READER_CHOICES[key] as unknown as readonly { id: ReaderStyle[K]; label: string }[]).map((option) => ({
          label: option.label,
          type: 'radio' as const,
          checked: style[key] === option.id,
          click: () => settings.set({ readerStyle: { ...settings.get().readerStyle, [key]: option.id } })
        }))
      })
      Menu.buildFromTemplate([
        pick('size', 'Text size'),
        pick('font', 'Font'),
        pick('width', 'Line width'),
        pick('theme', 'Colours'),
        { type: 'separator' },
        { label: 'Leave reader view', accelerator: keyFor('reader'), registerAccelerator: false, click: actions.toggleReader }
      ]).popup({ ...named('Reader view'), window, x: Math.round(x), y: Math.round(y) })
    },
    'tabs:capture': () => tabs.capture(),
    'omnibox:context-menu': (picked) =>
      popupOmniboxMenu(actions, window, searchPlaceById(picked, settings.get().searchKeywords), () => !chromeUi.isDestroyed() && chromeUi.send('omnibox:pasted')),
    'omnibox:refocus': () => {
      if (!chromeUi.isDestroyed()) chromeUi.focus()
    },
    'page:focus': () => tabs.focusActive(),
    'history:forget': (url) => history.delete(url),
    'tabs:split-link': () => tabs.toggleSplitLinked(),
    'tabs:split-keep': (id) => tabs.keepSplitSide(id),
    'tabs:context-menu': (id) => popupTabMenu(id, actions, window),
    'tabs:selection-menu': (ids) => popupSelectionMenu(ids, actions, window, () => !chromeUi.isDestroyed() && chromeUi.send('tabs:selection-done')),
    'tabs:sleep': (id) => tabs.sleep(id),
    'tabs:group-with': (id, other) => tabs.groupWith(id, other),
    'tabs:set-group': (id, name) => tabs.setGroup([id], name === '' ? tabs.freshGroupName() : name),
    'tabs:create-in-group': (name) => tabs.setGroup([tabs.create()], name),
    'tabs:pin': (id, pinned) => tabs.setPinned(id, pinned),
    'tabs:to-workspace': (id, workspace) => tabs.moveToWorkspace([id], workspace),
    'tabs:rename-group': (from, to) => {
      tabs.renameGroup(from, to)
      const renamed = to.trim().slice(0, 60)
      // An empty or unchanged name renames nothing, so the fold and colour stay where they are.
      if (!renamed || renamed === from) return
      // Keeps it folded if it was.
      const { collapsedTabGroups, tabGroupColours } = settings.get()
      if (collapsedTabGroups.includes(from)) settings.set({ collapsedTabGroups: collapsedTabGroups.map((name) => (name === from ? renamed : name)) })
      // And keeps its colour.
      // Own keys only, so a group named like an object's built-ins ("constructor") has no colour of its own.
      const colour = Object.hasOwn(tabGroupColours, from) ? tabGroupColours[from] : undefined
      if (colour) {
        const { [from]: _old, ...others } = tabGroupColours
        settings.set({ tabGroupColours: { ...others, [renamed]: colour } })
      }
    },
    'tabs:group-menu': (name) =>
      new Promise<'rename' | null>((resolve) => {
        let picked: 'rename' | null = null
        const collapsed = settings.get().collapsedTabGroups.includes(name)
        const fold = (on: boolean) => {
          const others = settings.get().collapsedTabGroups.filter((other) => other !== name)
          settings.set({ collapsedTabGroups: on ? [...others, name] : others })
        }
        const colourOf = () => (Object.hasOwn(settings.get().tabGroupColours, name) ? settings.get().tabGroupColours[name] : undefined)
        const colourGroup = (colour: TabGroupColour | null) => {
          const { [name]: _old, ...others } = settings.get().tabGroupColours
          settings.set({ tabGroupColours: colour ? { ...others, [name]: colour } : others })
        }
        Menu.buildFromTemplate([
          { label: 'Rename group', click: () => (picked = 'rename') },
          { label: collapsed ? 'Expand group' : 'Collapse group', click: () => fold(!collapsed) },
          {
            label: 'Colour',
            submenu: [
              { label: 'None', type: 'radio' as const, checked: !colourOf(), click: () => colourGroup(null) },
              ...TAB_GROUP_COLOURS.map((colour) => ({ label: TAB_GROUP_COLOUR_NAMES[colour], type: 'radio' as const, checked: colourOf() === colour, click: () => colourGroup(colour) }))
            ]
          },
          { type: 'separator' },
          {
            label: 'New tab in group',
            click: () => {
              const id = tabs.create()
              if (id !== null && id !== undefined) tabs.setGroup([id], name)
            }
          },
          {
            // The assistant opens with the group's pages already going with the message, to ask about them together.
            label: 'Ask about these tabs',
            enabled: tabs.snapshot().tabs.some((tab) => tab.group === name && /^https?:/i.test(tab.url)),
            click: () => {
              const ids = tabs.snapshot().tabs.filter((tab) => tab.group === name && /^https?:/i.test(tab.url)).slice(0, MAX_MENTIONED_TABS).map((tab) => tab.id)
              if (ids.length) tabs.create(`sc://assistant/?tabs=${ids.join(',')}`)
            }
          },
          { label: 'Copy links', click: () => actions.copyTabLinks(tabs.snapshot().tabs.filter((tab) => tab.group === name).map((tab) => tab.id)) },
          {
            label: 'Snooze group',
            submenu: SNOOZE_CHOICES.filter((choice) => choice !== 'site' && snoozeUntil(choice, Date.now()) !== null).map((choice) => ({ label: SNOOZE_LABELS[choice], click: () => actions.snoozeGroup(name, choice) }))
          },
          { type: 'separator' },
          { label: 'Ungroup', click: () => tabs.ungroup(name) },
          { label: 'Close group', toolTip: 'Keeps it, to reopen from the tab menu or the archive page', click: () => actions.closeGroup(name, true) },
          { label: 'Delete group', click: () => actions.closeGroup(name, false) }
        ]).popup({ ...named(`Tab group ${name}`), window, callback: () => setTimeout(() => resolve(picked), 0) })
      }),
    'tabs:open-in-background': (url) => {
      tabs.create(url, { activate: false, afterId: tabs.active?.id })
    },
    'bookmarks:list': () => bookmarks.list(),
    'bookmarks:toggle': (url, title) => {
      bookmarks.toggle(url, title)
      onBookmarksChanged()
    },
    'bookmarks:context-menu': (id) => {
      const bookmark = bookmarks.list().find((b) => b.id === id)
      if (bookmark) popupBookmarkMenu(bookmark, menuHooks)
    },
    'bookmarks:groups': () => bookmarks.groups(),
    'vpn:summary': () => core.vpnSummary(),
    'vpn:use-default': () => useVpnForAi(vpn),
    'browser:is-private': () => isPrivate,
    'vpn:menu': (x, y) => openVpnMenu(x, y),
    'passwords:summary': () => passwords.state(),
    'flags:get': () => readFlags(),
    'passwords:menu': (x, y) => openPasswordMenu(x, y),
    'window:controls': (shown) => actions.setWindowControls(shown),
    'window:site-colour': () => actions.siteColour(),
    'window:site-shade': (shade) => overlay.setSiteShade(shade),
    'window:frame': (background, foreground, dark) => actions.setFrameColours({ background, foreground, dark }),
    'window:pointer': () => {
      const cursor = screen.getCursorScreenPoint()
      const { x, y } = window.getContentBounds()
      return { x: cursor.x - x, y: cursor.y - y }
    },
    'window:menu-at': (x, y) => menuFromKeys(window, { x, y }),
    'window:control': (action) => {
      if (action === 'minimize') window.minimize()
      else if (action === 'maximize') (window.isMaximized() ? window.unmaximize() : window.maximize())
      else window.close()
    },
    // The extension side panel steps aside with the pages (TabManager's onResizing).
    'layout:resizing': (resizing) => tabs.setResizing(resizing),
    'extensions:summary': () => extensions.summary(),
    'extensions:menu': (x, y) => extensions.popupMenu(x, y),
    'extensions:anchor': (rect) => extensions.setAnchor(rect, window),
    'extensions:open': (id) => extensions.open(id),
    'extensions:panel-state': () => extensions.panelState(window),
    'extensions:panel-rect': ({ x, y, width, height }) =>
      extensions.setPanelBounds({ x: Math.round(x), y: Math.round(y), width: Math.max(0, Math.round(width)), height: Math.max(0, Math.round(height)) }, window),
    'extensions:panel-toggle': (id) => extensions.togglePanel(id),
    'extensions:panel-close': () => {
      extensions.closePanel()
      tabs.focusActive()
    },
    'bookmarks:drop': (dropped, place) => {
      const folder = bookmarks.drop(dropped, place)
      onBookmarksChanged()
      return folder
    },
    'bookmarks:rename-group': (id, name) => {
      bookmarks.renameGroup(id, name.trim())
      onBookmarksChanged()
    },
    'bookmarks:group-menu': (id, x, y) => {
      const group = bookmarks.groups().find((g) => g.id === id)
      const open = (url: string) => {
        if (tabs.active) actions.openAddress(tabs.active.id, url)
      }
      return group ? popupBookmarkGroup(group, menuHooks, open, x, y) : null
    },
    'bookmarks:edit-page': (url, title) => {
      if (!bookmarks.has(url)) {
        bookmarks.toggle(url, title)
        onBookmarksChanged()
      }
      const bookmark = bookmarks.list().find((b) => b.url === url)
      if (bookmark) editBookmark(bookmark, false)
    },
    'settings:get': () => settings.get(),
    'settings:set': (patch) => settings.set(patch),
    'find:query': (text, options) => tabs.find(text, options),
    // What sends these goes away once it has, and would leave the keys with nothing.
    'find:stop': () => {
      tabs.stopFind()
      tabs.focusActive()
    },
    'zoom:reset': () => {
      if (tabs.active) tabs.setZoom(tabs.active.id, actions.defaultZoom())
      tabs.focusActive()
    },
    'menu:open': (x, y, compact) => popupAppMenu(actions, settings.get().bookmarksBar === 'always', updates.state(), compact, window, x, y),
    'downloads:open-page': () => actions.openPage('downloads'),
    'ai:status': () => aiStore.status(),
    'ai:send': (streamId, request) => {
      core.onboarding.mark('assistant')
      void ai.send(streamId, request, (event) => {
        if (!chromeUi.isDestroyed()) chromeUi.send('ai:event', event)
      })
    },
    'ai:cancel': (streamId) => ai.cancel(streamId),
    'ai:compact': (messages) => ai.compactChat(messages.map(({ role, content }) => ({ role, content }))),
    'notes:save': (markdown, title) => saveNote(window, markdown, title, settings.get().notesFolder),
    'ai:voice': () => (settings.get().voiceInput ? ai.voiceStatus() : { available: false, service: null }),
    'ai:transcribe': (wav) => ai.transcribe(wav),
    'memory:add': (note) => aiStore.addMemory(note.trim()),
    'ai:set-site': (host, disabled) => aiStore.setSiteDisabled(host, disabled),
    'ai:open-settings': () => actions.openPage('ai'),
    'ai:enable-hosted': () => aiStore.enableHosted(),
    'ai:open-assistant': (text) => {
      ai.setPendingPrompt(text)
      if (tabs.active) tabs.navigate(tabs.active.id, 'sc://assistant')
    },
    'ai:open-chat': (id) => {
      tabs.create(`sc://assistant/?chat=${encodeURIComponent(id)}`, { afterId: tabs.active?.id })
    },
    'ai:agent-start': (streamId, goal, tabId) => {
      void ai.runAgent(streamId, goal, tabId, (event) => {
        if (!chromeUi.isDestroyed()) chromeUi.send('ai:event', event)
      })
    },
    'ai:agent-answer': (approvalId, allow, always) => ai.answerApproval(approvalId, allow, always),
    'tabs:organise': () => actions.organiseTabs(),
    'chats:list': () => listedChats(chats, core.services.kv),
    'chats:get': (id) => chats.get(id),
    'chats:save': (id, turns) => {
      if (settings.get().saveChats) chats.save(id, turns)
    },
    'chats:delete': (id) => {
      forgetChat(id, { chats, kv: core.services.kv, cowork: core.cowork })
      void ai.coder.forget(id)
    },
    'report:save': (name, format, content) => saveReport(window, name, format, content, (system, user) => ai.complete(system, user)),
    'privacy:toggle-site': (host) => {
      privacy.toggleSite(host)
      if (tabs.active) tabs.reload(tabs.active.id)
    },
    'reader:toggle': () => actions.toggleReader(),
    'coder:open-github': () => actions.openGithubInCode(),
    'downloads:panel': (anchor, started) => actions.downloadsPanel(anchor, started),
    'lists:toggle': (view, anchor) => overlay.toggleLists(view, anchor),
    'permissions:show-quiet': (requestId) => actions.showQuietPermission(requestId),
    'tabs:cleanup': () => actions.cleanupTabs(),
    'workspaces:switch': (id) => tabs.switchWorkspace(id),
    'workspaces:edit': (id, x, y, above) => editWorkspace(id, x, y, above),
    'workspaces:menu': (x, y) => workspacesMenu(x, y),
    'site:controls': (x, y) => openSiteControls(x, y),
    'site:tweak': (tabId, request) =>
      tweakSite(tabs.contentsFor(tabId), request.trim(), {
        settings,
        ready: () => aiStore.status().ready,
        isSiteOff: (host) => aiStore.disabledHosts().includes(host),
        complete: (system, user) => ai.complete(system, user)
      }),
    'updates:state': () => updates.state(),
    'updates:install': () => updates.install(),
    'updates:seen': () => updates.seenWhatsNew(),
    'briefs:summary': () => core.briefs?.summary() ?? { unseen: 0, latest: null },
    'briefs:open': () => {
      const latest = core.briefs?.summary().latest
      tabs.openInternal(latest ? `sc://briefs/#${latest.id}` : 'sc://briefs')
    },
    'briefs:dismiss': () => core.briefs?.markSeen(null),
    'study:summary': () => core.study?.summary() ?? { running: null, breakUntil: null, next: null, mode: 'stopwatch', todayBefore: 0, goalMinutes: 0 },
    'study:open': () => tabs.openInternal('sc://focus'),
    'study:toggle': () => actions.toggleStudy(),
    'study:menu': (x, y) => actions.studyMenu(x, y),
    'bookmarks:overflow-menu': (items, x, y) => {
      const open = (url: string) => {
        if (tabs.active) actions.openAddress(tabs.active.id, url)
      }
      popupBookmarkOverflow(items, menuHooks, open, x, y)
    },
    'profiles:menu': (x, y) => popupProfilesMenu(actions, window, x, y),
    'ai:open-source': (source, target) => core.openSource(source, target),
    'assistant-site:open': (id) => {
      chatSites.panel.open(chatSiteUrl(id))
      chatSites.panel.focus()
    },
    'assistant-site:hide': (closed) => {
      if (!chatSites.panel.state()) return
      chatSites.panel.close()
      // Going with the panel, the keys go back to the page; making way for scTerra's own, to its box.
      if (closed) tabs.focusActive()
      else chatSites.focusPanel()
    },
    'assistant-site:rect': (rect) => chatSites.panel.setBounds(wholeRect(rect)),
    'assistant-site:state': () => chatSites.panel.state(),
    'assistant-site:action': (action) => chatSites.panel.act(action),
    'assistant-site:menu': (x, y) => chatSites.menu(x, y),
    // Only sites the person put in the rail can open there.
    'sidebar-sites:toggle': (url) => {
      if (settings.get().sidebarSites.some((site) => site.url === url)) sidebar.sites.toggle(url)
    },
    'sidebar-sites:rect': (rect) => sidebar.sites.setBounds(wholeRect(rect)),
    'sidebar-sites:state': () => sidebar.sites.state(),
    'sidebar-sites:action': (action) => {
      sidebar.sites.act(action)
      if (action === 'close') tabs.focusActive()
    },
    'sidebar-sites:add-current': () => sidebar.addCurrent(),
    'sidebar-sites:menu': (url, x, y) => sidebar.menu(url, x, y),
    'chats:export': (turns) => saveChatMarkdown(window, turns, settings.get().downloadDir),
    'ai:style-menu': (x, y) => actions.styleMenu(x, y),
    'media:action': (id, action) => actions.mediaAction(id, action),
    'media:menu': (id, x, y) => actions.mediaMenu(id, x, y)
  }

  const call = (channel: CommandChannel, args: unknown[]) => {
    if (!validators[channel](args)) throw new Error(`Invalid arguments for ${channel}`)
    return (handlers[channel] as (...a: unknown[]) => unknown)(...args)
  }
  for (const channel of Object.keys(handlers) as CommandChannel[]) route(chromeUi, channel, (_event, ...args: unknown[]) => call(channel, args))
  // The lists under the new topbar are the sidebar's, drawn by the overlay. Its own places start at its
  // corner, not the window's.
  const fromCorner = (value: unknown, by: 'x' | 'y') => (typeof value === 'number' ? value + overlay.view.getBounds()[by] : value)
  for (const channel of LIST_COMMAND_CHANNELS) {
    route(overlay.view.webContents, channel, (_event, ...args: unknown[]) => {
      if (channel === 'study:menu') args = [fromCorner(args[0], 'x'), fromCorner(args[1], 'y')]
      if (channel === 'bookmarks:group-menu') args = [args[0], fromCorner(args[1], 'x'), fromCorner(args[2], 'y')]
      if (LIST_LEAVES.includes(channel)) overlay.closeLists()
      return call(channel, args)
    })
  }
  return () => unroute(chromeUi)
}
