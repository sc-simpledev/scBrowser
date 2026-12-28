/** Addresses that can't have a public certificate, so HTTPS-only leaves them alone. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host.includes('.') && !host.includes(':')) return true
  if (host === '::1' || host.endsWith('.local') || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.lan')) return true
  const octets = host.split('.').map(Number)
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n))) return false
  const [a, b] = octets as [number, number, number, number]
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254)
}

/** The https:// address for a page, or null if it shouldn't be upgraded. */
export function httpsUpgrade(url: string): string | null {
  if (!URL.canParse(url)) return null
  const parsed = new URL(url)
  if (parsed.protocol !== 'http:' || isLocalHost(parsed.hostname)) return null
  parsed.protocol = 'https:'
  return parsed.toString()
}

export const ACCENTS = [
  { id: 'teal', name: 'scSpace teal' },
  { id: 'ember', name: 'Ember' },
  { id: 'ocean', name: 'Ocean' },
  { id: 'forest', name: 'Forest' },
  { id: 'iris', name: 'Iris' },
  { id: 'rose', name: 'Rose' }
] as const

export type AccentId = (typeof ACCENTS)[number]['id']

export interface PaletteCommand {
  id: string
  label: string
  shortcut?: string
  /** Other words that find it, which its label doesn't have. */
  words?: string
  /** Changes a setting, rather than doing something. */
  setting?: boolean
  /** Hands what was typed to the AI to carry out on the open tabs. */
  ai?: boolean
}

export const PALETTE_COMMANDS: PaletteCommand[] = [
  { id: 'new-tab', label: 'New tab', shortcut: 'Ctrl T' },
  { id: 'private-window', label: 'New private window', shortcut: 'Ctrl Shift N' },
  { id: 'reopen-tab', label: 'Reopen closed tab', shortcut: 'Ctrl Shift T' },
  { id: 'find', label: 'Find in page', shortcut: 'Ctrl F' },
  { id: 'bookmark', label: 'Bookmark this page', shortcut: 'Ctrl D' },
  { id: 'bookmark-all-tabs', label: 'Bookmark all tabs in a new folder', shortcut: 'Ctrl Shift D' },
  { id: 'bookmarks-bar', label: 'Show or hide bookmarks bar', shortcut: 'Ctrl Shift B' },
  { id: 'reader', label: 'Reader view', shortcut: 'F9' },
  { id: 'read-aloud', label: 'Read this page aloud' },
  { id: 'focus-mode', label: 'Turn Focus Mode on or off' },
  { id: 'focus-15', label: 'Focus for 15 minutes' },
  { id: 'focus-25', label: 'Focus for 25 minutes' },
  { id: 'focus-50', label: 'Focus for 50 minutes' },
  { id: 'study-timer', label: 'Focus timer' },
  { id: 'study-toggle', label: 'Start or stop the focus timer' },
  { id: 'study-session', label: 'Start a focus countdown (rounds with breaks, like Pomodoro)' },
  { id: 'performance-mode', label: 'Turn Performance Mode on or off' },
  { id: 'site-blocker', label: 'Site blocker' },
  { id: 'vpn', label: 'VPN' },
  { id: 'passwords', label: 'Passwords' },
  { id: 'fill-password', label: 'Fill a saved password', shortcut: 'Ctrl Shift L' },
  { id: 'assistant', label: 'Open assistant', shortcut: 'Ctrl Shift A' },
  { id: 'summarise', label: 'Summarise this page' },
  { id: 'translate', label: 'Translate this page' },
  { id: 'organise-tabs', label: 'Organise tabs into groups' },
  { id: 'cleanup-tabs', label: 'Clean up tabs' },
  { id: 'tidy-titles', label: 'Tidy tab titles with AI' },
  { id: 'new-workspace', label: 'New workspace' },
  { id: 'ungroup-tabs', label: 'Remove tab groups' },
  { id: 'vertical-tabs', label: 'Switch tab layout' },
  { id: 'split', label: 'Split view with the next tab' },
  { id: 'new-window', label: 'New window', shortcut: 'Ctrl N' },
  { id: 'install-app', label: 'Install this site as an app' },
  { id: 'task-manager', label: 'Task Manager', shortcut: 'Shift Esc' },
  { id: 'link-hints', label: 'Link hints: click links and buttons with the keyboard', shortcut: 'Ctrl .' },
  { id: 'qr-code', label: 'QR code for this page' },
  { id: 'open-file', label: 'Open file', shortcut: 'Ctrl O' },
  { id: 'view-source', label: 'View page source', shortcut: 'Ctrl U' },
  { id: 'search-tabs', label: 'Search tabs', shortcut: 'Ctrl Shift E' },
  { id: 'pin-tab', label: 'Pin or unpin this tab' },
  { id: 'mute-tab', label: 'Mute or unmute this tab' },
  { id: 'history', label: 'History', shortcut: 'Ctrl H' },
  { id: 'bookmarks', label: 'Bookmarks', shortcut: 'Ctrl Shift O' },
  { id: 'downloads', label: 'Downloads', shortcut: 'Ctrl J' },
  { id: 'settings', label: 'Settings', shortcut: 'Ctrl ,' },
  { id: 'design', label: 'Design: change how scTerra looks', words: 'appearance theme colour color font customise customize look' },
  { id: 'ai-settings', label: 'AI setup' },
  { id: 'screenshot', label: 'Take a screenshot of this page', shortcut: 'Ctrl Shift S' },
  { id: 'screenshot-markup', label: 'Screenshot and mark up: boxes, arrows, blur' },
  { id: 'notifications', label: 'Notifications from sites, and Do not disturb' },
  { id: 'ask-region', label: 'Ask AI about part of the page' },
  { id: 'hide-part', label: 'Hide part of this page' },
  { id: 'tweak-site', label: 'Change how this site looks with AI' },
  { id: 'recap', label: 'Recap what I read yesterday' },
  { id: 'recap-week', label: 'Recap what I read this week' },
  { id: 'add-to-sidebar', label: 'Add this site to the sidebar' },
  { id: 'watch-page', label: 'Watch this page for changes' },
  { id: 'reading-list-add', label: 'Add this page to the reading list' },
  { id: 'reading-list', label: 'Reading list' },
  { id: 'highlights', label: 'Highlights' },
  { id: 'watched-pages', label: 'Watched pages' },
  { id: 'ai-briefs', label: 'Briefs' },
  { id: 'research-tabs', label: 'Research my open tabs into one report' },
  { id: 'save-split', label: 'Save this split view as a pair' },
  { id: 'get-started', label: 'Get started with scTerra' },
  { id: 'archived-tabs', label: 'Archived tabs' },
  { id: 'reopen-group', label: 'Reopen closed tab group' },
  { id: 'code', label: 'Terra Code: code with AI (beta)' },
  { id: 'terminal', label: 'scTerminal: a terminal in a tab', shortcut: 'Ctrl Shift `' },
  { id: 'forget-site', label: 'Forget this site' },
  { id: 'save-page', label: 'Save page', shortcut: 'Ctrl S' },
  { id: 'clear-data', label: 'Clear browsing data', shortcut: 'Ctrl Shift Delete' },
  { id: 'go-home', label: 'Go to the home page', shortcut: 'Alt Home' },
  { id: 'close-duplicates', label: 'Close duplicate tabs' },
  { id: 'copy-tab-links', label: 'Copy links of all tabs' },
  { id: 'copy-markdown-link', label: 'Copy this page as a Markdown link' },
  { id: 'group-by-site', label: 'Group tabs by site' },
  { id: 'mute-site', label: 'Mute or unmute this site in every tab' },
  { id: 'move-tab-window', label: 'Move this tab to a new window' },
  { id: 'keyboard-shortcuts', label: 'Keyboard shortcuts', shortcut: 'Ctrl /' },
  { id: 'new-chat', label: 'New chat with the assistant' },
  { id: 'temporary-chat', label: 'New temporary chat (not saved)' },
  { id: 'chat-artifacts', label: 'Artifacts: everything the assistant made' },
  { id: 'chat-projects', label: 'Assistant projects' },
  { id: 'print', label: 'Print', shortcut: 'Ctrl P' },
  // Only there with its flag on and a new tab in front.
  { id: 'screensaver', label: 'Screensaver' },
  { id: 'fullscreen', label: 'Full screen', shortcut: 'F11' },
  { id: 'devtools', label: 'Developer tools', shortcut: 'F12' }
]

/** Matches every typed word against a label, in any order. */
export function matchCommands(query: string, commands: PaletteCommand[] = PALETTE_COMMANDS): PaletteCommand[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return commands.filter((command) => words.every((word) => `${command.label} ${command.words ?? ''}`.toLowerCase().includes(word)))
}

/** Shortcuts are written for Windows and Linux; a Mac shows its own keys. */
export const shortcutLabel = (shortcut: string, platform: string) =>
  platform === 'darwin' ? shortcut.replace(/\bCtrl\b/g, '⌘').replace(/\bAlt\b/g, '⌥').replace(/\bShift\b/g, '⇧') : shortcut

/** What was blocked over the last seven days, for the new tab's privacy card. */
export interface PrivacyWeek {
  blocked: number
  /** Cookie banners turned down for the person. */
  banners: number
  /** Oldest first, ending today. `day` is `YYYY-MM-DD`. */
  daily: { day: string; blocked: number }[]
  /** The trackers stopped most often. */
  topHosts: { host: string; count: number }[]
}
