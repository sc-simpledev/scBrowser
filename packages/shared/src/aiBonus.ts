/**
 * More scTerra AI for people who make scTerra their default browser, and twice that again once
 * they've also opened the scSpace Discord invitation (1.1.6). The app says which in a header on
 * its requests to scTerra AI; the server multiplies its daily limits (see server/src/limits.ts).
 */

/** Times the usual daily scTerra AI limits, as the default browser. */
export const DEFAULT_BROWSER_BOOST = 5
/** Times that again, with the Discord invitation opened as well. */
export const DISCORD_BOOST = 2

export const BOOST_HEADER = 'x-scterra-boost'

export const DISCORD_INVITE = 'https://discord.gg/mPSefhTMD'

/** The invitation works until the start of this day, the person's own midnight. */
export const DISCORD_INVITE_ENDS = { year: 2027, month: 1, day: 1 }

export function discordInviteOpen(now: Date = new Date()): boolean {
  const { year, month, day } = DISCORD_INVITE_ENDS
  return now.getTime() < new Date(year, month - 1, day).getTime()
}

export interface AiBonusState {
  /** scTerra is the browser links from other apps open in. */
  isDefault: boolean
  /** The Discord invitation was opened from scTerra. */
  discord: boolean
  /** Times the usual daily limits that scTerra AI allows now. */
  multiplier: number
  /** The invitation can still be offered. */
  discordOpen: boolean
  /** This build can make itself the default (a development build can't). */
  canSetDefault: boolean
}

/** The Discord counts only on top of being the default browser. */
export const bonusMultiplier = (isDefault: boolean, discord: boolean): number => (isDefault ? DEFAULT_BROWSER_BOOST * (discord ? DISCORD_BOOST : 1) : 1)

/** The header's value, or null for none. */
export const boostHeader = (isDefault: boolean, discord: boolean): string | null => (isDefault ? (discord ? 'default, discord' : 'default') : null)

/** "5×", as the person reads it. */
export const timesLabel = (multiplier: number): string => `${multiplier}×`
