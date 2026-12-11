/** "Remember admin rights" (Linux and Windows): whether this computer can, and whether it's set up. */
export interface AdminRights {
  supported: boolean
  enabled: boolean
  /** Why it isn't supported, or why the last change didn't happen. */
  reason?: string
  /** Windows' helper covers only the whole-computer VPN, as updates there need no administrator. */
  platform?: 'linux' | 'windows'
}
