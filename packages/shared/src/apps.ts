/**
 * Apps: the assistant opening a desktop app and working in it, by looking at its window and
 * clicking and typing there. Everything here is the fixed policy the main process enforces on
 * every step, whatever the model asks: which apps it may never use, which keys it may press, and
 * what it may type without asking. None of it can be changed by the model.
 */

/** Shown wherever apps are turned on, and on the site. */
export const APPS_DISCLAIMER =
  'Very capable AI models can, rarely, try to get around limits like these. There’s a very small chance the assistant does something you didn’t ask for in an app, so watch it while it works, stop it if anything looks wrong, and don’t let it use apps that can reach things you can’t undo.'

/** What the controls are, in a line, for Settings and the approval. */
export const APPS_CONTROLS =
  'It only works in apps you approve, for one reply, and only while that app’s own window is in front. Risky apps, such as terminals, file managers, system settings, other browsers, code editors and password managers, ask with a warning first; it never opens admin prompts. Press Esc or Stop to stop it at any moment.'

/** The global key that stops the assistant in an app, wherever the focus is. */
export const APPS_STOP_KEY = 'CommandOrControl+Alt+Shift+S'
export const APPS_STOP_KEY_LABEL = 'Ctrl+Alt+Shift+S'
/** Also held while the assistant is in an app, as the plainest way to stop it. */
export const APPS_ESCAPE_KEY = 'Escape'

/**
 * Steps in apps one reply may take. There's no small cap, as a task in an app can take many steps;
 * this only ends a reply that's gone round in circles while nobody watched. Esc and Stop end it sooner.
 */
export const MAX_APP_ACTIONS = 500
/** Typed in one step, at most. */
export const MAX_APP_TEXT = 500
/** How long to wait for an app's window to appear after opening it. */
export const APP_OPEN_WAIT_MS = 20_000
/** Apps one reply may have open at once. */
export const MAX_APPS_PER_REPLY = 6

/**
 * What a risky app can reach beyond itself, said when it asks: a shell, the system, every file,
 * the web without scTerra's limits, other computers, or programs of every kind.
 */
export type AppRiskKind = 'terminal' | 'scripts' | 'launcher' | 'system' | 'software' | 'remote' | 'files' | 'browser' | 'code' | 'secrets'

/** Apps that are never opened or used, whatever the person says: why, in a word. */
export type AppNeverKind = 'admin' | 'self'

/**
 * Apps the assistant may open only after the person says yes to a warning that names what the app
 * can reach. Matched as whole words of the app's name, id, program, window class and process.
 */
const RISKY_WORDS: Record<AppRiskKind, string[]> = {
  terminal: [
    'terminal', 'konsole', 'xterm', 'uxterm', 'rxvt', 'urxvt', 'alacritty', 'kitty', 'wezterm', 'tilix', 'terminator', 'guake', 'yakuake', 'tilda', 'foot', 'ghostty',
    'terminology', 'sakura', 'lxterminal', 'qterminal', 'kgx', 'console', 'conhost', 'cmd', 'command prompt', 'powershell', 'pwsh', 'windows terminal', 'wt', 'iterm', 'iterm2',
    'warp', 'hyper', 'cool retro term', 'mintty', 'cygwin', 'git bash', 'bash', 'sh', 'zsh', 'fish', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'nushell', 'wsl', 'putty', 'ssh', 'mosh',
    'ptyxis', 'blackbox', 'black box', 'tabby', 'contour', 'rio', 'st', 'termius', 'cosmic term', 'eterm', 'aterm', 'mlterm', 'extraterm', 'kmscon'
  ],
  scripts: [
    'python', 'python3', 'node', 'nodejs', 'deno', 'bun', 'perl', 'ruby', 'php', 'lua', 'java', 'javaw', 'openjdk', 'wscript', 'cscript', 'mshta', 'osascript', 'script editor',
    'automator', 'shortcuts', 'applescript', 'rundll32', 'regsvr32', 'autohotkey', 'autokey', 'keyboard maestro', 'hammerspoon', 'xdotool', 'ydotool', 'power automate',
    'task scheduler', 'taskschd', 'crontab', 'blender', 'godot', 'wine', 'wine64', 'winecfg', 'bottles', 'lutris', 'playonlinux', 'crossover', 'unity', 'unity hub', 'unreal',
    'unreal editor', 'freecad', 'octave', 'matlab', 'scilab', 'processing', 'arduino', 'arduino ide', 'mu editor'
  ],
  launcher: ['krunner', 'albert', 'ulauncher', 'rofi', 'dmenu', 'spotlight', 'alfred', 'raycast', 'launchy', 'wox', 'powertoys', 'run'],
  system: [
    'applicationframehost', 'application frame host', 'immersivecontrolpanel', 'msconfig', 'system configuration', 'settings', 'system settings', 'system preferences', 'control panel', 'control center',
    'gnome control center', 'systemsettings', 'regedit', 'registry editor', 'gpedit', 'mmc', 'services', 'task manager', 'taskmgr', 'resource monitor', 'activity monitor',
    'system monitor', 'ksysguard', 'plasma systemmonitor', 'htop', 'btop', 'top', 'disk utility', 'disks', 'gnome disks', 'gparted', 'partition manager', 'partitionmanager',
    'diskpart', 'disk management', 'device manager', 'event viewer', 'computer management', 'timeshift', 'users and groups', 'user accounts', 'migration assistant',
    'directory utility', 'boot camp', 'startup disk', 'recovery'
  ],
  software: ['msiexec', 'installer', 'apt', 'dpkg', 'rpm', 'dnf', 'yum', 'pacman', 'zypper', 'snap store', 'brew', 'synaptic', 'software center', 'software', 'discover', 'plasma discover', 'gnome software', 'muon', 'app store', 'software properties', 'software updater', 'update manager'],
  remote: [
    'teamviewer', 'anydesk', 'rustdesk', 'remmina', 'krdc', 'vnc', 'vncviewer', 'realvnc', 'tightvnc', 'remote desktop', 'mstsc', 'parsec', 'splashtop', 'vinagre', 'connections',
    'screen sharing', 'virtualbox', 'vmware', 'virt manager', 'gnome boxes', 'boxes', 'qemu', 'hyper v', 'parallels', 'utm', 'docker', 'docker desktop', 'podman'
  ],
  files: ['explorer', 'file explorer', 'finder', 'dolphin', 'nautilus', 'files', 'nemo', 'thunar', 'pcmanfm', 'pcmanfm qt', 'caja', 'krusader', 'double commander', 'total commander', 'file manager'],
  browser: [
    'firefox', 'chrome', 'google chrome', 'chromium', 'chromium browser', 'msedge', 'microsoft edge', 'brave', 'brave browser', 'vivaldi', 'opera', 'safari', 'epiphany', 'falkon',
    'konqueror', 'librewolf', 'waterfox', 'tor browser', 'torbrowser', 'qutebrowser', 'floorp', 'midori'
  ],
  code: [
    'code', 'vscode', 'visual studio code', 'vscodium', 'codium', 'cursor', 'windsurf', 'zed', 'idea', 'intellij', 'pycharm', 'webstorm', 'clion', 'goland', 'rider', 'phpstorm',
    'rubymine', 'datagrip', 'android studio', 'fleet', 'visual studio', 'devenv', 'xcode', 'eclipse', 'netbeans', 'emacs', 'vim', 'gvim', 'neovim', 'nvim', 'kate', 'kdevelop',
    'geany', 'sublime text', 'sublime', 'notepad++', 'jupyter', 'spyder', 'thonny', 'idle', 'rstudio', 'qt creator', 'qtcreator', 'gnome builder', 'builder', 'lapce', 'git gui',
    'gitk', 'git cola'
  ],
  // Stored passwords and keys: every picture of the window goes to the model's provider (the owner's choice: a yes opens them).
  secrets: [
    'keychain', 'keychain access', 'passwords', 'seahorse', 'kwallet', 'kwalletmanager', 'kwalletmanager5', '1password', 'bitwarden', 'keepass', 'keepassx', 'keepassxc', 'lastpass',
    'dashlane', 'enpass', 'proton pass', 'authenticator', 'authy', 'gnupg', 'gpg', 'kleopatra', 'kgpg', 'credential manager'
  ]
}

/**
 * Apps the assistant never opens or uses, even with a yes: prompts that hand out admin rights, the
 * system's protection, and scTerra itself.
 */
const NEVER_WORDS: Record<AppNeverKind, string[]> = {
  admin: ['pkexec', 'polkit', 'sudo', 'gksu', 'gksudo', 'kdesu', 'kdesudo', 'runas', 'windows security', 'sechealthui', 'defender', 'firewall', 'gufw', 'bitlocker', 'filevault'],
  self: ['scterra', 'scbrowser']
}

/** An app the person lets the assistant open without asking, on this computer. */
export interface AllowedApp {
  id: string
  /** What it runs. The same id running something else is another app, and asks. */
  program: string
  name: string
}

export const MAX_ALLOWED_APPS = 100

export const isAllowedApps = (value: unknown): value is AllowedApp[] =>
  Array.isArray(value) && value.length <= MAX_ALLOWED_APPS && value.every((app: AllowedApp | null) => [app?.id, app?.program, app?.name].every((part) => typeof part === 'string' && part.length <= 1000))

export const sameApp = (a: Pick<AllowedApp, 'id' | 'program'>, b: Pick<AllowedApp, 'id' | 'program'>): boolean => a.id === b.id && a.program === b.program

/** What each kind of risky app could do, as the warning says it. */
export const APP_RISK_TEXT: Record<AppRiskKind, string> = {
  terminal: 'a terminal: from it, the assistant could run any command on your computer',
  scripts: 'a program that runs scripts or drives other apps: from it, the assistant could do almost anything on your computer',
  launcher: 'a launcher: from it, the assistant could start any program or command',
  system: 'part of the system’s settings or tools: the assistant could change how your computer works',
  software: 'a software manager: the assistant could install or remove programs',
  remote: 'a way into other computers or virtual machines: the assistant could work on those too',
  files: 'a file manager: from it, the assistant could open, move or delete any of your files and start other programs',
  browser: 'another browser, without scTerra’s limits: the assistant could reach the sites you’re signed in to there',
  code: 'a code editor, most of which have a terminal built in: the assistant could change any file and run commands',
  secrets: 'a password manager or key store: the assistant could see, copy and change your saved passwords and keys, and every picture of its window, passwords shown included, goes to the AI model’s provider'
}

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/\.(exe|app|desktop|lnk|appimage|bin)$/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim()

/** Every listed word, in its plain form, with what it means. Never wins where a word is in both. */
const WORDS = new Map<string, { kind: AppRiskKind | AppNeverKind; never: boolean }>()
for (const [kind, words] of Object.entries(RISKY_WORDS)) for (const word of words) WORDS.set(normalise(word), { kind: kind as AppRiskKind, never: false })
for (const [kind, words] of Object.entries(NEVER_WORDS)) for (const word of words) WORDS.set(normalise(word), { kind: kind as AppNeverKind, never: true })

/** Why an app is risky or never used: the word that matched, its kind, and whether a yes can open it. */
export type AppRisk = { word: string; never: true; kind: AppNeverKind } | { word: string; never: false; kind: AppRiskKind }

/**
 * Whether any of an app's names makes it risky or never used: never wins over risky. Each name is
 * checked whole, and as each run of its words, so "org.kde.konsole", "Konsole" and
 * "/usr/bin/konsole" are all caught, as is "GNOME Terminal" by its "terminal".
 */
export function appRisk(...names: (string | null | undefined)[]): AppRisk | null {
  let risky: AppRisk | null = null
  for (const raw of names) {
    if (!raw) continue
    // A path counts by its last part; a reverse-domain id by each part.
    const name = raw.split(/[\\/]/).at(-1) ?? raw
    // As written, and with joined-up words split (KWalletManager, PowerShell), so either form is caught.
    for (const form of [name, name.replace(/([a-z])([A-Z])/g, '$1 $2')]) {
      const words = normalise(form).split(' ').filter(Boolean)
      for (let start = 0; start < words.length; start++) {
        for (let end = start + 1; end <= Math.min(words.length, start + 4); end++) {
          const phrase = words.slice(start, end).join(' ')
          const found = WORDS.get(phrase)
          if (!found) continue
          if (found.never) return { word: phrase, never: true, kind: found.kind as AppNeverKind }
          risky ??= { word: phrase, never: false, kind: found.kind as AppRiskKind }
        }
      }
    }
  }
  return risky
}

/** The word that puts an app on either list, or null: for lists of what's plainly fine to offer. */
export function blockedApp(...names: (string | null | undefined)[]): string | null {
  return appRisk(...names)?.word ?? null
}

/**
 * Desktop file categories that mean a way out of the app: terminals, development tools, the
 * system's settings and tools, package managers, file managers and browsers ask with a warning;
 * security tools are never used.
 */
const CATEGORY_KINDS: Record<string, AppRiskKind | 'never'> = {
  terminalemulator: 'terminal', shell: 'terminal', consoleonly: 'terminal', development: 'code', ide: 'code', debugger: 'code', revisioncontrol: 'code', filemanager: 'files',
  filesystem: 'files', webbrowser: 'browser', remoteaccess: 'remote', emulator: 'remote', packagemanager: 'software', settings: 'system', desktopsettings: 'system',
  hardwaresettings: 'system', monitor: 'system', system: 'system', security: 'never'
}

/** The category that makes an app risky or never used, or null. The most telling wins: System says least. */
export function categoryRisk(categories: readonly string[] | undefined): AppRisk | null {
  const found = (categories ?? []).map((category) => category.trim()).filter((category) => CATEGORY_KINDS[category.toLowerCase()])
  const never = found.find((category) => CATEGORY_KINDS[category.toLowerCase()] === 'never')
  if (never) return { word: never, never: true, kind: 'admin' }
  const pick = found.find((category) => category.toLowerCase() !== 'system') ?? found[0]
  return pick ? { word: pick, never: false, kind: CATEGORY_KINDS[pick.toLowerCase()] as AppRiskKind } : null
}

/** The category that puts an app on either list, or null. */
export function blockedCategory(categories: readonly string[] | undefined): string | null {
  return categoryRisk(categories)?.word ?? null
}

/**
 * Apps where any click could send a message, post, pay or buy: every step in them asks first, in
 * every mode, Auto included, as sending and paying do elsewhere.
 */
const ASK_EVERY_STEP = /\b(mail|e ?mail|outlook|thunderbird|evolution|kmail|geary|mailspring|spark|airmail|slack|discord|teams|zoom|skype|signal|telegram|whatsapp|messenger|messages|element|wechat|line|viber|threema|mattermost|rocket ?chat|banking|bank|wallet|paypal|venmo|cash ?app|revolut|wise|stripe|steam|epic games|store|shop|amazon|ebay|uber|lyft|doordash|deliveroo|twitter|x|facebook|instagram|tiktok|linkedin|reddit|mastodon|bluesky)\b/i

/** Whether every step in this app asks first, whatever the mode. */
export function asksEveryStep(...names: (string | null | undefined)[]): boolean {
  const plain = (text: string) => text.replace(/[._\-/\\]+/g, ' ')
  return names.some((name) => !!name && (ASK_EVERY_STEP.test(plain(name)) || ASK_EVERY_STEP.test(plain(name.replace(/([a-z])([A-Z])/g, '$1 $2')))))
}

/**
 * Windows the assistant stops at, by title, even inside an app it may use. Admin prompts stop it
 * everywhere; password windows everywhere but in a password manager the person approved, whose
 * windows are the point. Places where code runs (a terminal tab, a macro editor, developer tools)
 * stop it only in an app the person didn't approve as risky.
 */
const ADMIN_TITLE = /\b(sudo|authenticat(?!ors?\b)\w*|polkit|administrator|elevat\w*|user account control|run as)\b/i
const SECRET_TITLE = /\b(password|passphrase|keychain|wallet|authenticators?)\b/i
const RISKY_TITLE = /\b(terminal|console|command prompt|powershell|shell|basic ide|visual basic|vba|macros?|macro selector|script editor|developer tools|devtools|registry|task manager)\b/i

/**
 * Why a window's title keeps the assistant out of it, or null. `risky`: the app was approved as a
 * risky one, or the kind it was approved as (a password manager's own windows may say password).
 */
export function blockedTitle(title: string, risky: boolean | AppRiskKind = false): string | null {
  const match = ADMIN_TITLE.exec(title) ?? (risky === 'secrets' ? null : SECRET_TITLE.exec(title)) ?? (risky ? null : RISKY_TITLE.exec(title))
  return match ? match[1]!.toLowerCase() : null
}

/**
 * The keys the assistant may press, as `ctrl+s` and the like: moving, selecting and editing within
 * the app. Nothing that switches apps, opens a run box or launcher, closes things or reaches the
 * system, such as the Windows or Super key, Alt+Tab, Alt+F4 or Ctrl+Alt+T.
 */
const ALLOWED_KEYS = new Set([
  'enter', 'tab', 'shift+tab', 'escape', 'backspace', 'delete', 'space', 'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown',
  'shift+up', 'shift+down', 'shift+left', 'shift+right', 'shift+home', 'shift+end', 'shift+enter', 'shift+pageup', 'shift+pagedown',
  'ctrl+a', 'ctrl+c', 'ctrl+v', 'ctrl+x', 'ctrl+z', 'ctrl+y', 'ctrl+shift+z', 'ctrl+s', 'ctrl+f', 'ctrl+b', 'ctrl+i', 'ctrl+u', 'ctrl+n', 'ctrl+enter',
  'ctrl+home', 'ctrl+end', 'ctrl+left', 'ctrl+right', 'ctrl+up', 'ctrl+down', 'ctrl+backspace', 'ctrl+delete', 'ctrl+shift+left', 'ctrl+shift+right',
  'ctrl+shift+home', 'ctrl+shift+end', 'ctrl+plus', 'ctrl+minus', 'ctrl+0'
])

const KEY_NAMES: Record<string, string> = {
  return: 'enter', esc: 'escape', del: 'delete', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', pgup: 'pageup', pgdn: 'pagedown',
  page_up: 'pageup', page_down: 'pagedown', spacebar: 'space', control: 'ctrl', cmd: 'ctrl', command: 'ctrl', meta: 'ctrl', '+': 'plus', '=': 'plus', '-': 'minus'
}
const MODIFIER_ORDER = ['ctrl', 'shift']

/**
 * A key or key combination in the one form the drivers take (`ctrl+shift+z`), or null if it isn't
 * one the assistant may press. Cmd counts as Ctrl, so the same words work on a Mac.
 */
export function appKey(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 40) return null
  const parts = value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .split(/\+(?=.)/)
    .map((part) => KEY_NAMES[part] ?? part)
  if (parts.length === 0 || parts.some((part) => !part)) return null
  const key = parts.at(-1)!
  const modifiers = [...new Set(parts.slice(0, -1))]
  if (modifiers.some((modifier) => !MODIFIER_ORDER.includes(modifier))) return null
  modifiers.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b))
  const combo = [...modifiers, key].join('+')
  return ALLOWED_KEYS.has(combo) ? combo : null
}

/** The keys, listed for the model. */
export const APP_KEYS_LIST = [...ALLOWED_KEYS].join(', ')

/**
 * Text to type, as it may be typed: no control characters but new lines and tabs, and not too
 * long. Null if nothing is left.
 */
export function appText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.replace(/\r\n?/g, '\n').replace(/[^\P{C}\n\t]/gu, '')
  return text && text.length <= MAX_APP_TEXT ? text : null
}

/**
 * Typed text that reads like a command, a script or a formula that reaches outside the app: it
 * always asks first, in every mode, even where typing otherwise wouldn't.
 */
const RISKY_TEXT = /(\bsudo\b|\brm\s+-|\bchmod\b|\bcurl\b|\bwget\b|\bpowershell\b|\bcmd(\.exe)?\b|\bbash\b|\bsh\s+-c\b|\|\s*(ba)?sh\b|\bexec\s*\(|\beval\s*\(|\bshell\s*\(|\bsystem\s*\(|\bsubprocess\b|\bos\.system\b|\bcreateobject\b|wscript\.shell|\bstart-process\b|\binvoke-expression\b|\biex\b|doshellscript|do shell script|\bosascript\b|\bpython3?\s+-c\b|\bnode\s+-e\b|=\s*(webservice|hyperlink|dde|filterxml|call|register|exec)\s*\(|^\s*=\s*cmd\||\bmacro\b|\bvba\b|https?:\/\/|\bftp:\/\/|file:\/\/|\\\\[a-z0-9])/i

/** Why typing this always asks first, or null. */
export function riskyAppText(text: string): string | null {
  return RISKY_TEXT.test(text) ? 'It reads like a command, a script, a link or a formula that reaches outside the app.' : null
}

// sudo and its kin anywhere on the line; su only where a command starts, as it's a word in some languages.
const ADMIN_TEXT = /\b(sudo|pkexec|doas|gsudo|kdesu|kdesudo|gksu|gksudo|runas)\b|(^|[;&|(`\n]|\$\()\s*su(\s|$)|-verb\s+runas\b/i

/** Why typing this asks in every mode, Full auto included: a command run as admin (1.1.7). */
export function adminAppText(text: string): string | null {
  return ADMIN_TEXT.test(text) ? 'It runs a command as admin (sudo or the like), which asks in every mode, Full auto included.' : null
}

/** Kept of what's been typed on the current line, so a command split over several steps is still seen whole. */
export const APP_LINE_KEPT = 2000

/** The line typed so far after typing this: what follows the last new line, or all of it. */
export function nextTypedLine(line: string, typed: string): string {
  const whole = line + typed
  const at = whole.lastIndexOf('\n')
  return (at === -1 ? whole : whole.slice(at + 1)).slice(-APP_LINE_KEPT)
}

/** One step in an app, as the model asks for it. */
export type AppAction =
  | { kind: 'look' }
  | { kind: 'click'; x: number; y: number; button: 'left' | 'right'; double: boolean }
  | { kind: 'type'; text: string }
  | { kind: 'key'; key: string }
  | { kind: 'scroll'; x: number; y: number; direction: 'up' | 'down'; amount: number }

const ACTIONS = ['look', 'click', 'double_click', 'right_click', 'type', 'key', 'scroll'] as const

/** A point in the last picture of the window, in its pixels. */
const point = (value: unknown, size: number): number | null => {
  const n = typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < size ? Math.round(n) : null
}

/**
 * A step as the model sent it, checked: a known action, a point inside the last picture it saw,
 * a key it may press and text it may type. A string says what's wrong.
 */
export function appAction(input: Record<string, unknown>, picture: { width: number; height: number } | null): AppAction | string {
  const action = typeof input.action === 'string' ? input.action.trim().toLowerCase() : ''
  if (!(ACTIONS as readonly string[]).includes(action)) return `Give action: one of ${ACTIONS.join(', ')}.`
  if (action === 'look') return { kind: 'look' }
  if (action === 'type') {
    const text = appText(input.text)
    return text ? { kind: 'type', text } : `Give text: at most ${MAX_APP_TEXT} characters, with no control characters but new lines and tabs.`
  }
  if (action === 'key') {
    const key = appKey(input.key)
    return key ? { kind: 'key', key } : `That key isn't one the assistant may press. It may press: ${APP_KEYS_LIST}.`
  }
  if (!picture) return 'Look at the app first (action look), then give points in that picture.'
  const x = point(input.x, picture.width)
  const y = point(input.y, picture.height)
  if (x === null || y === null) return `Give x and y inside the last picture, which is ${picture.width} by ${picture.height} pixels.`
  if (action === 'scroll') {
    const direction = input.direction === 'up' ? 'up' : input.direction === 'down' ? 'down' : null
    if (!direction) return 'Give direction: up or down.'
    const amount = typeof input.amount === 'number' && Number.isFinite(input.amount) ? Math.max(1, Math.min(10, Math.round(input.amount))) : 3
    return { kind: 'scroll', x, y, direction, amount }
  }
  return { kind: 'click', x, y, button: action === 'right_click' ? 'right' : 'left', double: action === 'double_click' }
}

/** A step in words: as done, for the steps under the reply, or as a question, for the approval. */
export function describeAppAction(action: AppAction, app: string, ask = false): string {
  const said = (done: string, asking: string) => (ask ? asking : done)
  switch (action.kind) {
    case 'look':
      return said(`Looked at ${app}`, `Look at ${app}?`)
    case 'click': {
      const verb = action.double ? said('Double-clicked', 'Double-click') : action.button === 'right' ? said('Right-clicked', 'Right-click') : said('Clicked', 'Click')
      return `${verb} at ${action.x}, ${action.y} in ${app}${ask ? '?' : ''}`
    }
    case 'type':
      return `${said('Typed', 'Type')} “${action.text.length > 60 ? `${action.text.slice(0, 59)}…` : action.text}” in ${app}${ask ? '?' : ''}`
    case 'key':
      return `${said('Pressed', 'Press')} ${action.key} in ${app}${ask ? '?' : ''}`
    case 'scroll':
      return `${said('Scrolled', 'Scroll')} ${action.direction} in ${app}${ask ? '?' : ''}`
  }
}

/** Whether this is a Wayland session. Apps are used there through XWayland, its X11 server for older apps. */
export function waylandSession(env: Record<string, string | undefined>): boolean {
  return env.XDG_SESSION_TYPE === 'wayland' || !!env.WAYLAND_DISPLAY
}

/** Why apps can't be used on this computer, or null when they can. */
export function appsUnsupported(platform: string, env: Record<string, string | undefined>): string | null {
  if (platform === 'win32' || platform === 'darwin') return null
  if (platform !== 'linux') return 'Apps can be used on Windows, macOS and Linux only.'
  // Wayland doesn't let one app see or control another, so apps are opened on XWayland, which needs its display.
  if (!env.DISPLAY && waylandSession(env)) {
    return 'This Wayland session has no XWayland, and the assistant can only see and control apps through it, so it can’t use apps here. Turn XWayland on, or log in with an X11 session (on Kubuntu: “Plasma (X11)” at the login screen), to use them.'
  }
  if (!env.DISPLAY) return 'There’s no X11 display to use apps on.'
  return null
}
