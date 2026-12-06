import type { Config } from './config.ts'

/**
 * Counters that expire. Memory for one server; Deno KV (`deno_kv.ts`) or a Durable Object
 * (`worker.ts`) to share them across several.
 */
export interface CounterStore {
  add(key: string, amount: number, ttlMs: number): Promise<number>
  get(key: string): Promise<number>
}

export class MemoryStore implements CounterStore {
  private readonly counters = new Map<string, { value: number; expires: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  private live(key: string) {
    const entry = this.counters.get(key)
    if (entry && entry.expires <= this.now()) {
      this.counters.delete(key)
      return undefined
    }
    return entry
  }

  add(key: string, amount: number, ttlMs: number): Promise<number> {
    const entry = this.live(key)
    const value = (entry?.value ?? 0) + amount
    this.counters.set(key, { value, expires: entry?.expires ?? this.now() + ttlMs })
    return Promise.resolve(value)
  }

  get(key: string): Promise<number> {
    return Promise.resolve(this.live(key)?.value ?? 0)
  }
}

const MINUTE = 60_000
const DAY = 86_400_000

export type LimitResult = { allowed: true } | { allowed: false; code: 'rate_limited' | 'daily_limit' | 'busy'; retryAfterSeconds: number }

/** The address to limit by. Headers can be forged, so they count only behind a known proxy. */
export function clientAddress(request: Request, remote: string, trustedProxyHops: number): string {
  let address = remote
  if (trustedProxyHops > 0) {
    const chain = (request.headers.get('x-forwarded-for') ?? '').split(',').map((part) => part.trim()).filter(Boolean)
    address = chain.at(-trustedProxyHops) ?? remote
  }
  // One IPv6 customer usually owns a whole /64, so limit the block rather than each address.
  return address.includes(':') ? ipv6Block(address) : address
}

/**
 * The first four groups of an IPv6 address, written out in full. `::` can stand for zeros inside
 * those four, and cutting the short form would then keep part of the address's own end.
 */
function ipv6Block(address: string): string {
  // An IPv4 address written as IPv6 (::ffff:1.2.3.4) is limited as that IPv4 address.
  if (address.includes('.')) return address.slice(address.lastIndexOf(':') + 1)
  const [head = '', tail] = address.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')
}

/** A reply that hasn't released its slot by now is treated as gone, so a lost release can't block an address forever. */
const SLOT_MS = 15 * MINUTE

export class Limiter {
  /** Start times of the replies each address has running. */
  private readonly active = new Map<string, number[]>()

  constructor(
    private readonly store: CounterStore,
    private readonly config: Config,
    private readonly now: () => number = Date.now
  ) {}

  private day = () => Math.floor(this.now() / DAY)
  private secondsToTomorrow = () => Math.ceil((DAY - (this.now() % DAY)) / 1000)
  private tokensKey = (ip: string) => `tokens:${this.day()}:${ip}`
  private globalKey = () => `global:${this.day()}`

  /** Checks every limit and, if allowed, holds a concurrency slot until `release`. */
  async admit(ip: string): Promise<LimitResult> {
    const { config } = this
    if ((await this.store.get(this.globalKey())) >= config.globalTokensPerDay) {
      return { allowed: false, code: 'busy', retryAfterSeconds: this.secondsToTomorrow() }
    }
    if ((await this.store.get(this.tokensKey(ip))) >= config.tokensPerDay) {
      return { allowed: false, code: 'daily_limit', retryAfterSeconds: this.secondsToTomorrow() }
    }
    const running = (this.active.get(ip) ?? []).filter((start) => this.now() - start < SLOT_MS)
    if (running.length >= config.concurrentPerIp) {
      return { allowed: false, code: 'rate_limited', retryAfterSeconds: 5 }
    }
    const minute = Math.floor(this.now() / MINUTE)
    if ((await this.store.add(`minute:${minute}:${ip}`, 1, MINUTE * 2)) > config.requestsPerMinute) {
      return { allowed: false, code: 'rate_limited', retryAfterSeconds: 60 }
    }
    if ((await this.store.add(`requests:${this.day()}:${ip}`, 1, DAY * 2)) > config.requestsPerDay) {
      return { allowed: false, code: 'daily_limit', retryAfterSeconds: this.secondsToTomorrow() }
    }
    this.active.set(ip, [...running, this.now()])
    return { allowed: true }
  }

  release(ip: string): void {
    const running = this.active.get(ip)?.slice(1) ?? []
    if (running.length > 0) this.active.set(ip, running)
    else this.active.delete(ip)
  }

  async recordTokens(ip: string, tokens: number): Promise<void> {
    await this.store.add(this.tokensKey(ip), tokens, DAY * 2)
    await this.store.add(this.globalKey(), tokens, DAY * 2)
  }

  /** Frees the reply's slot and charges its tokens. */
  async finish(ip: string, tokens: number): Promise<void> {
    this.release(ip)
    await this.recordTokens(ip, tokens)
  }
}
