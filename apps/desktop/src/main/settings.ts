import { nativeTheme } from 'electron'
import { DEFAULT_NEW_TAB, DEFAULT_SETTINGS, MAX_ALLOWED_APPS, moveNewTab, sameApp, sanitizeSettings, type AllowedApp, type Settings } from '@scbrowser/shared'
import type { KeyValueRepo } from './storage/kv'

const KEY = 'settings'
const VERTICAL_DEFAULT_APPLIED = 'settings:vertical-default-applied'
const TEAL_DEFAULT_APPLIED = 'settings:teal-default-applied'
/** 1.1.3's move to apps on changed only the copy in memory, so it was lost at the next start; this one is saved. */
const APPS_DEFAULT_SAVED = 'settings:apps-default-saved'
/** Moving to another VPN server became on by default in 1.1.6. */
const FAILOVER_DEFAULT_SAVED = 'settings:vpn-failover-default-saved'
/** The logo and Now playing came to the new tab in 1.2.4. */
const NEW_TAB_MOVED = 'settings:new-tab-logo-media'
/** When each setting last changed (`changedAt`). */
const CHANGED_AT_KEY = 'settings:changed-at'

export class SettingsStore {
  private settings: Settings
  private readonly listeners = new Set<(settings: Settings) => void>()

  constructor(private readonly kv: KeyValueRepo) {
    this.settings = { ...DEFAULT_SETTINGS, ...sanitizeSettings(kv.get(KEY)) }
    const before = JSON.stringify(this.settings)
    // Settings are saved whole, so profiles from before vertical tabs became the default
    // hold the old default. Move them over once; a later choice of horizontal is kept.
    if (!kv.get(VERTICAL_DEFAULT_APPLIED)) {
      kv.set(VERTICAL_DEFAULT_APPLIED, true)
      this.settings.tabLayout = 'vertical'
    }
    // The same for the scSpace theme: profiles on the old default accent move to teal.
    if (!kv.get(TEAL_DEFAULT_APPLIED)) {
      kv.set(TEAL_DEFAULT_APPLIED, true)
      if (this.settings.accent === 'ember') this.settings.accent = 'teal'
    }
    // Using apps became on by default (after 1.1.2, the owner's choice), with a notice on the next
    // message. Profiles that only hold the old default move over; one turned off by hand stays off.
    if (!kv.get(APPS_DEFAULT_SAVED)) {
      kv.set(APPS_DEFAULT_SAVED, true)
      if (!('appControl' in this.changedAt())) this.settings.appControl = true
    }
    // The same for moving to another VPN server when one stops: on, unless it was turned off by hand.
    if (!kv.get(FAILOVER_DEFAULT_SAVED)) {
      kv.set(FAILOVER_DEFAULT_SAVED, true)
      if (!('vpnFailover' in this.changedAt())) this.settings.vpnFailover = true
    }
    if (!kv.get(NEW_TAB_MOVED)) {
      kv.set(NEW_TAB_MOVED, true)
      this.settings.newTab = moveNewTab({ ...DEFAULT_NEW_TAB, ...this.settings.newTab })
    }
    // Full auto lasts until scTerra closes: each start is back on Auto, so it's only ever on after
    // its warning was read that session (1.1.7).
    if (this.settings.assistantPermission === 'full') this.settings.assistantPermission = 'auto'
    // A move is saved at once: kept only in memory, the next start would read the old value back.
    if (JSON.stringify(this.settings) !== before) kv.set(KEY, this.settings)
    nativeTheme.themeSource = this.settings.theme
  }

  get(): Settings {
    return this.settings
  }

  set(patch: unknown): void {
    const clean = sanitizeSettings(patch)
    // Apps are on for a new profile, with a notice in the chat. Once turned off they come back on
    // only through allowApps, after the person's yes in a dialog of the main process: never from a
    // page, a settings file or sync. Turning them off works from anywhere.
    if (clean.appControl === true) delete clean.appControl
    // The same for apps that open without a question: they can only be taken off here.
    if (clean.appsAllowed) clean.appsAllowed = this.settings.appsAllowed.filter((app) => clean.appsAllowed!.some((kept) => sameApp(kept, app)))
    this.apply(clean)
  }

  /** Turns on the assistant's use of apps. Only for after the person has said yes to the warning. */
  allowApps(): void {
    this.apply({ appControl: true })
  }

  /** Lets the assistant open an app without asking. Only for after the person has said so, to its question about that app. */
  allowApp({ id, program, name }: AllowedApp): void {
    const others = this.settings.appsAllowed.filter((app) => !sameApp(app, { id, program }))
    this.apply({ appsAllowed: [...others, { id, program, name }].slice(-MAX_ALLOWED_APPS) })
  }

  private apply(clean: Partial<Settings>): void {
    const now = Date.now()
    const changed = Object.keys(clean).filter((key) => JSON.stringify(clean[key as keyof Settings]) !== JSON.stringify(this.settings[key as keyof Settings]))
    this.settings = { ...this.settings, ...clean }
    this.kv.set(KEY, this.settings)
    if (changed.length > 0) this.kv.set(CHANGED_AT_KEY, { ...this.changedAt(), ...Object.fromEntries(changed.map((key) => [key, now])) })
    nativeTheme.themeSource = this.settings.theme
    for (const listener of this.listeners) listener(this.settings)
  }

  /** When each setting was last changed, for Settings' Changed lately. Kept on this computer only. */
  changedAt(): Record<string, number> {
    const saved = this.kv.get(CHANGED_AT_KEY)
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? Object.fromEntries(Object.entries(saved).filter(([, at]) => Number.isFinite(at))) as Record<string, number> : {}
  }

  subscribe(listener: (settings: Settings) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
