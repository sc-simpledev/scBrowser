import type { PermissionRequest, Session, WebContents } from 'electron'
import { quietNotificationRequest, type PermissionPrompt, type SitePermission, type TabId } from '@scbrowser/shared'
import type { PermissionsRepo } from './storage/permissions'

interface Pending {
  contents: WebContents
  prompt: PermissionPrompt
  tabId: TabId | null
  respond: (allow: boolean) => void
  /** Stops listening to the page, once the question is answered or gone. */
  detach: () => void
}

/** Harmless capabilities that pages get without being asked. */
const ALWAYS_ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock'])

/** Maps Chromium's permission names to the ones shown to people; null means not promptable. */
export function toSitePermissions(permission: string, mediaTypes: readonly string[] = []): SitePermission[] | null {
  switch (permission) {
    case 'media': {
      const wanted: SitePermission[] = []
      if (mediaTypes.includes('video')) wanted.push('camera')
      if (mediaTypes.includes('audio')) wanted.push('microphone')
      return wanted.length > 0 ? wanted : null
    }
    case 'geolocation':
      return ['location']
    case 'notifications':
      return ['notifications']
    case 'clipboard-read':
      return ['clipboard']
    case 'midi':
    case 'midiSysex':
      return ['midi']
    default:
      return null
  }
}

const originOf = (url: string) => {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

interface PermissionServiceOptions {
  tabIdFor: (contents: WebContents) => TabId | null
  /** Each window shows the question belonging to its own open tab, or to the site in its side panel, which is no tab. */
  windows: () => { activeTabId: TabId | null; inPanel?: (contents: WebContents) => boolean; show: (prompt: PermissionPrompt | null) => void }[]
  /** A page tried to open another app. Refused here, then asked about and opened separately. */
  onExternal: (contents: WebContents, url: string, requester: string) => void
  /** Whether a page may play protected (DRM) video and music: on unless turned off, everywhere or for its site. */
  protectedContent?: (url: string) => boolean
  /** scTerra's own interface, whose microphone button records only when pressed. */
  isOwnUi?: (contents: WebContents) => boolean
  /** A page was let use the camera or microphone, so it may be recording from now on. */
  onCapture?: (contents: WebContents) => void
  /** How notification requests are quieted (Settings › Site permissions). */
  quietMode?: () => 'auto' | 'always' | 'never'
}

/** A click or key in the page this recently counts as the person asking for what the site then requests. */
const GESTURE_MS = 5000

export class PermissionService {
  private readonly pending: Pending[] = []
  private nextRequestId = 1
  private readonly lastInput = new WeakMap<WebContents, number>()

  /** A page was clicked or typed in. */
  noteInput(contents: WebContents): void {
    this.lastInput.set(contents, Date.now())
  }

  constructor(
    private readonly repo: PermissionsRepo,
    private readonly options: PermissionServiceOptions
  ) {}

  /** Applies these rules to a session; containers each have their own. */
  attach(session: Session): void {
    const { repo, options } = this
    session.setPermissionRequestHandler((contents, permission, answer, details) => {
      const respond = (allowed: boolean) => {
        if (allowed && permission === 'media') options.onCapture?.(contents)
        answer(allowed)
      }
      if (ALWAYS_ALLOWED.has(permission)) return respond(true)
      // The assistant's microphone button, in scTerra's own interface: sound only, never the camera.
      const media = (details as PermissionRequest & { mediaTypes?: string[] }).mediaTypes ?? []
      if (permission === 'media' && options.isOwnUi?.(contents) && media.length > 0 && media.every((type) => type === 'audio')) return respond(true)
      // Like Chrome, protected content plays without asking, unless the person turned it off.
      if (permission === 'mediaKeySystem') return respond(/^https:/i.test(details.requestingUrl) && (options.protectedContent?.(details.requestingUrl) ?? false))
      if (permission === 'openExternal') {
        respond(false)
        const { externalURL } = details as PermissionRequest & { externalURL?: string }
        if (externalURL) options.onExternal(contents, externalURL, details.requestingUrl)
        return
      }
      const mediaTypes = (details as PermissionRequest & { mediaTypes?: string[] }).mediaTypes
      const wanted = toSitePermissions(permission, mediaTypes)
      const origin = originOf(details.requestingUrl)
      if (!wanted || !origin || !/^https?:/.test(origin)) return respond(false)

      const decisions = wanted.map((p) => repo.get(origin, p))
      if (decisions.includes(false)) return respond(false)
      if (decisions.every((d) => d === true)) return respond(true)

      const decided = repo.list().filter((one) => one.permission === 'notifications')
      const quiet =
        wanted.length === 1 &&
        wanted[0] === 'notifications' &&
        quietNotificationRequest(options.quietMode?.() ?? 'auto', Date.now() - (this.lastInput.get(contents) ?? 0) < GESTURE_MS, { blocked: decided.filter((one) => !one.allowed).length, allowed: decided.filter((one) => one.allowed).length })
      // Like Chrome, leaving the page dismisses the question, so it can't be answered over another site.
      // Nothing is saved: the site asks again next time.
      const dismiss = () => {
        this.drop(entry)
        respond(false)
      }
      const gone = () => this.drop(entry)
      const entry: Pending = {
        prompt: { requestId: this.nextRequestId++, origin, permissions: wanted, ...(quiet ? { quiet } : {}) },
        contents,
        tabId: options.tabIdFor(contents),
        respond,
        detach: () => {
          contents.off('did-navigate', dismiss)
          contents.off('destroyed', gone)
        }
      }
      this.pending.push(entry)
      contents.once('did-navigate', dismiss)
      contents.once('destroyed', gone)
      this.refresh()
    })

    session.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
      if (permission === 'mediaKeySystem') return options.protectedContent?.(requestingOrigin) ?? false
      if (permission === 'media' && contents && options.isOwnUi?.(contents) && details.mediaType !== 'video') return true
      const wanted = toSitePermissions(permission, details.mediaType ? [details.mediaType] : [])
      const origin = originOf(requestingOrigin)
      // The names of speakers and headphones, which go with the microphone's, as in Chrome.
      if ((permission as string) === 'speaker-selection') return !!origin && repo.get(origin, 'microphone') === true
      if (!wanted || !origin) return true
      const decisions = wanted.map((p) => repo.get(origin, p))
      // Notifications send without a further request, so they need an explicit yes. So do the names of the
      // person's cameras and microphones, which any site could otherwise list ("Ana's AirPods"). That's the check
      // with a `securityOrigin`: the other is a page asking how things stand, and "denied" would stop it asking to use them.
      if (permission === 'notifications' || (permission === 'media' && details.securityOrigin)) return decisions.every((d) => d === true)
      return !decisions.includes(false)
    })
  }

  decide(requestId: number, allow: boolean): void {
    const entry = this.pending.find((p) => p.prompt.requestId === requestId)
    if (!entry) return
    for (const permission of entry.prompt.permissions) this.repo.set(entry.prompt.origin, permission, allow)
    this.drop(entry)
    entry.respond(allow)
    // A site that asked more than once, or in another tab, has its answer now, and mustn't ask it all again.
    for (const other of this.pending.filter((p) => p.prompt.origin === entry.prompt.origin)) {
      const decisions = other.prompt.permissions.map((permission) => this.repo.get(other.prompt.origin, permission))
      const refused = decisions.includes(false)
      if (!refused && !decisions.every((decision) => decision === true)) continue
      this.drop(other)
      other.respond(!refused)
    }
  }

  /** The crossed bell was pressed: the held request becomes the usual popup. */
  unquiet(requestId: number): void {
    const entry = this.pending.find((p) => p.prompt.requestId === requestId)
    if (!entry) return
    delete entry.prompt.quiet
    this.refresh()
  }

  /** Re-evaluates which prompt to show, e.g. after switching tabs. */
  refresh(): void {
    for (const { activeTabId, inPanel, show } of this.options.windows()) show(this.pending.find((p) => (p.tabId === null ? inPanel?.(p.contents) : p.tabId === activeTabId))?.prompt ?? null)
  }

  private drop(entry: Pending): void {
    entry.detach()
    const index = this.pending.indexOf(entry)
    if (index !== -1) this.pending.splice(index, 1)
    this.refresh()
  }
}
