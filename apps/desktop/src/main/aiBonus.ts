import { execFile } from 'node:child_process'
import { app, shell } from 'electron'
import { bonusMultiplier, boostHeader, BOOST_HEADER, discordInviteOpen, DISCORD_INVITE, type AiBonusState } from '@scbrowser/shared'

/** When the Discord invitation was opened from scTerra. */
const DISCORD_KEY = 'ai-bonus:discord'
/** The announcement after an update was shown, so it isn't shown again. */
const ANNOUNCED_KEY = 'ai-bonus:announced'
/** How long a check of the default browser holds before it's made again, as people change it in system settings. */
const RECHECK_MS = 10 * 60_000

type Kv = { get(key: string): unknown; set(key: string, value: unknown): void }
export type RunCommand = (file: string, args: string[]) => Promise<string>

const run: RunCommand = (file, args) =>
  new Promise((resolve, reject) => execFile(file, args, { windowsHide: true, timeout: 10_000 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout)))))

/**
 * Windows lists a browser in Default apps only once it says what it is (1.1.6): a ProgID for links
 * and one for web pages, its capabilities, and a line in RegisteredApplications. All under the
 * person's own key, so no admin prompt. Before this, scTerra couldn't be picked there at all.
 */
export const WINDOWS_CLIENT = 'scTerra'
export const WINDOWS_URL_PROGID = 'scTerraURL'
export const WINDOWS_HTML_PROGID = 'scTerraHTML'
const CLIENT_KEY = `HKCU\\Software\\Clients\\StartMenuInternet\\${WINDOWS_CLIENT}`
const CAPABILITIES = `Software\\Clients\\StartMenuInternet\\${WINDOWS_CLIENT}\\Capabilities`
const USER_CHOICE = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice'

export function windowsRegistration(exe: string): string[][] {
  const open = `"${exe}" "%1"`
  const icon = `${exe},0`
  const add = (key: string, name: string | null, data: string) => ['add', key, ...(name === null ? ['/ve'] : ['/v', name]), '/t', 'REG_SZ', '/d', data, '/f']
  const progId = (id: string, label: string, url: boolean) => [
    add(`HKCU\\Software\\Classes\\${id}`, null, label),
    ...(url ? [add(`HKCU\\Software\\Classes\\${id}`, 'URL Protocol', '')] : []),
    add(`HKCU\\Software\\Classes\\${id}\\DefaultIcon`, null, icon),
    add(`HKCU\\Software\\Classes\\${id}\\shell\\open\\command`, null, open)
  ]
  return [
    ...progId(WINDOWS_URL_PROGID, 'scTerra link', true),
    ...progId(WINDOWS_HTML_PROGID, 'scTerra web page', false),
    add(CLIENT_KEY, null, WINDOWS_CLIENT),
    add(`${CLIENT_KEY}\\DefaultIcon`, null, icon),
    add(`${CLIENT_KEY}\\shell\\open\\command`, null, `"${exe}"`),
    add(`HKCU\\${CAPABILITIES}`, 'ApplicationName', WINDOWS_CLIENT),
    add(`HKCU\\${CAPABILITIES}`, 'ApplicationDescription', 'scTerra: Browse the World'),
    add(`HKCU\\${CAPABILITIES}`, 'ApplicationIcon', icon),
    add(`HKCU\\${CAPABILITIES}\\StartMenu`, 'StartMenuInternet', WINDOWS_CLIENT),
    add(`HKCU\\${CAPABILITIES}\\URLAssociations`, 'http', WINDOWS_URL_PROGID),
    add(`HKCU\\${CAPABILITIES}\\URLAssociations`, 'https', WINDOWS_URL_PROGID),
    add(`HKCU\\${CAPABILITIES}\\FileAssociations`, '.htm', WINDOWS_HTML_PROGID),
    add(`HKCU\\${CAPABILITIES}\\FileAssociations`, '.html', WINDOWS_HTML_PROGID),
    add('HKCU\\Software\\RegisteredApplications', WINDOWS_CLIENT, CAPABILITIES)
  ]
}

/** The value `reg query` printed, or '' for none. */
export function regValue(output: string): string {
  return /REG_\w+\s+(.*)$/m.exec(output)?.[1]?.trim() ?? ''
}

/** Whether Windows itself opens links in scTerra: the person's own choice, not just a key scTerra wrote. */
export async function windowsIsDefault(runCommand: RunCommand = run): Promise<boolean> {
  try {
    return regValue(await runCommand('reg', ['query', USER_CHOICE, '/v', 'ProgId'])) === WINDOWS_URL_PROGID
  } catch {
    return false
  }
}

/** Writes the registration when it's missing or points at another copy of scTerra. Quick when it's there. */
export async function registerOnWindows(exe: string, runCommand: RunCommand = run): Promise<void> {
  const command = `"${exe}" "%1"`
  const current = await runCommand('reg', ['query', `HKCU\\Software\\Classes\\${WINDOWS_URL_PROGID}\\shell\\open\\command`, '/ve']).then(regValue, () => '')
  const registered = await runCommand('reg', ['query', 'HKCU\\Software\\RegisteredApplications', '/v', WINDOWS_CLIENT]).then(regValue, () => '')
  if (current === command && registered === CAPABILITIES) return
  for (const args of windowsRegistration(exe)) await runCommand('reg', args)
}

export interface AiBonusHost {
  platform: NodeJS.Platform
  packaged: boolean
  /** Linux and Macs: what Electron says. */
  isProtocolDefault: () => boolean
  setProtocolDefault: () => void
  openSettings: (url: string) => Promise<void>
  runCommand: RunCommand
  exe: string
}

const electronHost = (): AiBonusHost => ({
  platform: process.platform,
  packaged: app.isPackaged,
  isProtocolDefault: () => app.isDefaultProtocolClient('https'),
  setProtocolDefault: () => {
    app.setAsDefaultProtocolClient('http')
    app.setAsDefaultProtocolClient('https')
  },
  openSettings: (url) => shell.openExternal(url),
  runCommand: run,
  exe: process.execPath
})

/**
 * More scTerra AI for making scTerra the default browser, and twice that for opening the scSpace
 * Discord from it (1.1.6). The answer goes to scTerra AI in a header with each request; whether
 * scTerra is the default is checked again every ten minutes, so changing it back takes it away.
 */
export class AiBonus {
  private isDefault = false
  private checkedAt = 0
  private checking: Promise<boolean> | null = null
  private round = 0

  constructor(
    private readonly kv: Kv,
    private readonly onChange: (state: AiBonusState) => void = () => undefined,
    private readonly host: AiBonusHost = electronHost(),
    private readonly now: () => number = Date.now
  ) {}

  private discord(): boolean {
    return typeof this.kv.get(DISCORD_KEY) === 'number'
  }

  state(): AiBonusState {
    const discord = this.discord()
    return {
      isDefault: this.isDefault,
      discord,
      multiplier: bonusMultiplier(this.isDefault, discord),
      discordOpen: discordInviteOpen(new Date(this.now())),
      canSetDefault: this.host.packaged
    }
  }

  /** What goes with each request to scTerra AI. Asks again in the background once the answer is old. */
  headers(): Record<string, string> {
    if (!this.checking && this.now() - this.checkedAt > RECHECK_MS) this.checking = this.refresh().then(() => this.isDefault).finally(() => (this.checking = null))
    const value = boostHeader(this.isDefault, this.discord())
    return value ? { [BOOST_HEADER]: value } : {}
  }

  /** Checks the default browser now. When checks overlap, the one started last decides. */
  async refresh(): Promise<AiBonusState> {
    const mine = ++this.round
    const answer = await this.check()
    if (mine === this.round) {
      const was = this.isDefault
      this.isDefault = answer
      this.checkedAt = this.now()
      if (was !== this.isDefault) this.onChange(this.state())
    }
    return this.state()
  }

  private async check(): Promise<boolean> {
    try {
      if (this.host.platform === 'win32') return await windowsIsDefault(this.host.runCommand)
      return this.host.isProtocolDefault()
    } catch {
      return false
    }
  }

  /** Lists scTerra in Windows' Default apps. Done at each start, and quick once it's there. */
  async registerOnWindows(): Promise<void> {
    if (this.host.platform !== 'win32' || !this.host.packaged) return
    await registerOnWindows(this.host.exe, this.host.runCommand).catch((error: unknown) => console.warn('Could not list scTerra as a browser', error))
  }

  /**
   * Asks to be the default browser. Windows only lets the person choose, in its own settings, so
   * that opens at scTerra's page there. Linux sets it at once; a Mac asks first.
   */
  async makeDefault(): Promise<AiBonusState> {
    if (!this.host.packaged) return this.state()
    if (this.host.platform === 'win32') {
      await this.registerOnWindows()
      await this.host.openSettings(`ms-settings:defaultapps?registeredAppUser=${WINDOWS_CLIENT}`).catch(() => this.host.openSettings('ms-settings:defaultapps'))
    } else {
      this.host.setProtocolDefault()
    }
    return this.refresh()
  }

  /** Notes the invitation as opened, and gives its address to open. Null once it has run out. */
  joinDiscord(): string | null {
    if (!discordInviteOpen(new Date(this.now()))) return null
    if (!this.discord()) {
      this.kv.set(DISCORD_KEY, this.now())
      this.onChange(this.state())
    }
    return DISCORD_INVITE
  }

  /**
   * Whether to show the announcement now: once, on the first start after an update, unless there's
   * nothing left to offer. A new profile hears about it on the welcome page instead.
   */
  async announceAfterUpdate(updated: boolean): Promise<boolean> {
    if (this.kv.get(ANNOUNCED_KEY) === true) return false
    if (!updated) return false
    this.kv.set(ANNOUNCED_KEY, true)
    const { isDefault, discord, discordOpen } = await this.refresh()
    return !isDefault || (!discord && discordOpen)
  }

  /** A new profile has the welcome page, which says the same. */
  markAnnounced(): void {
    this.kv.set(ANNOUNCED_KEY, true)
  }
}
