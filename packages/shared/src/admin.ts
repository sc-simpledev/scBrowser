/** "Remember admin rights" (Linux): whether this computer can, and whether it's set up. */
export interface AdminRights {
  supported: boolean
  enabled: boolean
  /** Why it isn't supported, or why the last change didn't happen. */
  reason?: string
}
