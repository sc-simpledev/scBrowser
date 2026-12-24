/** AI traffic gets an in-memory session, so browsing cookies are never attached. */
export const AI_PARTITION = 'scb-ai'

/** What scTerra AI's server says it can do: tool calls, and pictures. */
export interface HostedCapabilities {
  tools: boolean
  vision: boolean
  /** The most tools it takes in one request. Missing from servers that don't say (1.2.1's and before), which take 32. */
  maxTools?: number
}

const OLD_MAX_TOOLS = 32

/**
 * The tools of one request, no more than scTerra AI's server takes: with more it turns the request
 * down whole, and the model went without any. MCP servers' tools are the ones left off, from the end.
 */
export function fitTools<T extends { name: string }>(tools: T[], features: HostedCapabilities | null): T[] {
  const most = features?.maxTools ?? OLD_MAX_TOOLS
  const over = tools.length - most
  if (over <= 0) return tools
  const left = new Set(tools.filter((tool) => tool.name.startsWith('mcp__')).slice(-over))
  return tools.filter((tool) => !left.has(tool)).slice(0, most)
}

/** Checked again after this long, so a change on the server reaches the app without an update. */
const FRESH_MS = 60 * 60 * 1000
/** After a failed check, the next one is this soon. */
const RETRY_MS = 60 * 1000
/** A chat waits at most this long for the first check before going without tools. */
const WAIT_MS = 5_000

/**
 * Reads the answer to `/v1/models`. A server from before tools and pictures (1.1.5 and earlier)
 * answers without `capabilities`, and gets neither, so the app works with either server.
 */
export function readCapabilities(body: unknown): HostedCapabilities {
  const first = (body as { data?: unknown } | null)?.data
  const capabilities = Array.isArray(first) ? (first[0] as { capabilities?: unknown } | undefined)?.capabilities : undefined
  const flags = capabilities && typeof capabilities === 'object' ? (capabilities as Record<string, unknown>) : {}
  const { maxTools } = flags
  return { tools: flags.tools === true, vision: flags.vision === true, ...(Number.isInteger(maxTools) && (maxTools as number) > 0 ? { maxTools: maxTools as number } : {}) }
}

/** Asks scTerra AI's server what it can do, at most hourly, and remembers the answer. */
export class HostedFeatures {
  private known: HostedCapabilities | null = null
  private checkedAt = -Infinity
  private url: string | null = null
  private checking: Promise<HostedCapabilities | null> | null = null

  constructor(
    private readonly fetchJson: (url: string, signal: AbortSignal) => Promise<unknown>,
    /** Called when the answer changes, so pages showing what the model can do update. */
    private readonly changed: () => void = () => undefined,
    private readonly now: () => number = Date.now
  ) {}

  /** What's known now, or null before the first answer. Starts a check when out of date. */
  current(baseUrl: string): HostedCapabilities | null {
    if (baseUrl !== this.url) this.forget(baseUrl)
    if (this.now() - this.checkedAt >= FRESH_MS) void this.check(baseUrl)
    return this.known
  }

  /** As `current`, but waits a few seconds for the first answer rather than go without. */
  async fresh(baseUrl: string): Promise<HostedCapabilities | null> {
    const known = this.current(baseUrl)
    if (known || !this.checking) return known
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), WAIT_MS)))
    try {
      return await Promise.race([this.checking, late])
    } finally {
      clearTimeout(timer)
    }
  }

  private forget(baseUrl: string): void {
    this.url = baseUrl
    this.known = null
    this.checkedAt = -Infinity
    this.checking = null
  }

  private check(baseUrl: string): Promise<HostedCapabilities | null> {
    if (this.checking) return this.checking
    // Counted from the start, so a slow answer doesn't set off a second check.
    this.checkedAt = this.now()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)
    const checking = this.fetchJson(`${baseUrl.replace(/\/+$/, '')}/models`, controller.signal)
      .then((body) => {
        if (this.url !== baseUrl) return null
        const next = readCapabilities(body)
        const before = this.known
        this.known = next
        if (!before || before.tools !== next.tools || before.vision !== next.vision) this.changed()
        return next
      })
      .catch(() => {
        // Unreachable or not JSON: keep what was known, and try again soon.
        if (this.url === baseUrl) this.checkedAt = this.now() - FRESH_MS + RETRY_MS
        return this.url === baseUrl ? this.known : null
      })
      .finally(() => {
        clearTimeout(timer)
        if (this.checking === checking) this.checking = null
      })
    this.checking = checking
    return checking
  }
}
