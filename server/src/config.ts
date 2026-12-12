import { ADDRESS_SHARE, MAX_BOOST } from './limits.ts'

export interface Config {
  port: number
  /** How many proxies sit in front of us. 0 means use the connection's address. */
  trustedProxyHops: number
  requestsPerMinute: number
  requestsPerDay: number
  tokensPerDay: number
  /**
   * Stops all free usage for the day, across every visitor, to cap what it can cost. By default
   * big enough that someone with the whole bonus (10 times `tokensPerDay`) uses at most half of it.
   */
  globalTokensPerDay: number
  concurrentPerIp: number
  maxBodyBytes: number
  maxInputChars: number
  /** Pictures in one request, across the whole conversation sent. */
  maxImages: number
  maxOutputTokens: number
}

function number(env: (name: string) => string | undefined, name: string, fallback: number): number {
  const value = env(name)
  if (value === undefined) return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be a positive number`)
  return parsed
}

export function loadConfig(env: (name: string) => string | undefined): Config {
  const tokensPerDay = number(env, 'TOKENS_PER_DAY', 7_200_000)
  return {
    port: number(env, 'PORT', 8787),
    trustedProxyHops: number(env, 'TRUSTED_PROXY_HOPS', 0),
    requestsPerMinute: number(env, 'REQUESTS_PER_MINUTE', 30),
    requestsPerDay: number(env, 'REQUESTS_PER_DAY', 3600),
    tokensPerDay,
    // 144,000,000 with the default 7,200,000: the advertised 10 times fits in the half one address may use.
    globalTokensPerDay: number(env, 'GLOBAL_TOKENS_PER_DAY', (tokensPerDay * MAX_BOOST) / ADDRESS_SHARE),
    concurrentPerIp: number(env, 'CONCURRENT_PER_IP', 2),
    // Room for the app's photos (up to 6, each at most 1568 pixels across) and its newest pictures of an app.
    maxBodyBytes: number(env, 'MAX_BODY_BYTES', 8_000_000),
    maxInputChars: number(env, 'MAX_INPUT_CHARS', 300_000),
    // The app sends up to 6 photos, plus the pictures from its newest 3 rounds of tools.
    maxImages: number(env, 'MAX_IMAGES', 20),
    // What the app asks for. A lower cap cuts long reports off part-way.
    maxOutputTokens: number(env, 'MAX_OUTPUT_TOKENS', 16_000)
  }
}
