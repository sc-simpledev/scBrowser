import type { AuthInfo, AuthenticationResponseDetails, WebContents } from 'electron'
import type { TabId } from '@scbrowser/shared'

export interface AuthPrompt {
  requestId: number
  host: string
  realm: string
  insecure: boolean
}

interface Pending {
  contents: WebContents
  prompt: AuthPrompt
  tabId: TabId | null
  respond: (username?: string, password?: string) => void
  /** Stops listening to the page, once the question is answered or gone. */
  detach: () => void
}

interface HttpAuthOptions {
  tabIdFor: (contents: WebContents) => TabId | null
  activeTabId: () => TabId | null
  /** A page that isn't a tab but is in sight: the side panel's, or a link preview's. */
  inPanel?: (contents: WebContents) => boolean
  onPromptChanged: (prompt: AuthPrompt | null) => void
}

/** Sites and proxies asking for a password. Nothing is stored, so Chromium asks again next session. */
export class HttpAuthService {
  private readonly pending: Pending[] = []
  private nextRequestId = 1

  constructor(private readonly options: HttpAuthOptions) {}

  ask(contents: WebContents, details: AuthenticationResponseDetails, info: AuthInfo, respond: Pending['respond']): void {
    const address = new URL(details.url)
    // Leaving the page drops the question, so it can't appear over a different site.
    const abandon = () => this.drop(entry)
    const entry: Pending = {
      contents,
      prompt: {
        requestId: this.nextRequestId++,
        host: info.isProxy ? `Proxy ${info.host}:${info.port}` : address.host,
        realm: info.realm,
        insecure: !info.isProxy && address.protocol === 'http:'
      },
      tabId: this.options.tabIdFor(contents),
      respond,
      // Both listeners go however the question ends, so a tab asked many times doesn't collect them.
      detach: () => {
        contents.off('did-navigate', abandon)
        contents.off('destroyed', abandon)
      }
    }
    this.pending.push(entry)
    contents.once('did-navigate', abandon)
    contents.once('destroyed', abandon)
    this.refresh()
  }

  answer(requestId: number, login: { username: string; password: string } | null): void {
    const entry = this.pending.find((p) => p.prompt.requestId === requestId)
    if (!entry) return
    // A page often asks for several things at once, each turned away on its own: one answer does for them all, as in Chrome.
    const { host, realm } = entry.prompt
    const same = this.pending.filter((p) => p.contents === entry.contents && p.prompt.host === host && p.prompt.realm === realm)
    for (const one of same) this.drop(one, false)
    this.refresh()
    for (const one of same) {
      if (login) one.respond(login.username, login.password)
      else one.respond()
    }
  }

  refresh(): void {
    const active = this.options.activeTabId()
    this.options.onPromptChanged(this.pending.find((p) => (p.tabId === null ? this.options.inPanel?.(p.contents) : p.tabId === active))?.prompt ?? null)
  }

  private drop(entry: Pending, refresh = true): void {
    entry.detach()
    const index = this.pending.indexOf(entry)
    if (index !== -1) this.pending.splice(index, 1)
    if (refresh) this.refresh()
  }
}
