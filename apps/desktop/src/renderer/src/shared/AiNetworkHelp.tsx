import { useEffect, useState } from 'react'
import { Button } from '@scbrowser/ui'
import { STARTING_VPN_NOTE, type VpnSummary } from '@scbrowser/shared'
import { CHAT_CARD } from './chatLook'

export interface AiNetworkHelpProps {
  message: string
  /** Whether the person has VPN connections of their own, or 'removed' after "Remove VPN". */
  loadHasVpn: () => Promise<boolean | 'removed'>
  /** Turns the VPN on: theirs, or the starting (Default) one when they have none. */
  useVpn: () => Promise<VpnSummary>
  onRetry: () => void
  onOpenVpn: () => void
  compact?: boolean
}

/**
 * Shown when AI couldn't be reached at all. Some networks (schools, workplaces, some countries)
 * block Cloudflare Workers, where scTerra AI runs, and a VPN usually gets around that.
 */
export function AiNetworkHelp({ message, loadHasVpn, useVpn, onRetry, onOpenVpn, compact }: AiNetworkHelpProps) {
  const [hasVpn, setHasVpn] = useState<boolean | 'removed' | null>(null)
  const [state, setState] = useState<'idle' | 'connecting' | 'failed'>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void loadHasVpn().then(setHasVpn, () => setHasVpn(false))
  }, [loadHasVpn])

  const turnOn = () => {
    setState('connecting')
    setError(null)
    void useVpn()
      .then((summary) => {
        if (summary.enabled) {
          setState('idle')
          onRetry()
        } else {
          setState('failed')
          setError(summary.error ?? "The VPN didn't connect.")
        }
      })
      .catch((reason: Error) => {
        setState('failed')
        setError(reason.message.replace(/^.*Error: /, ''))
      })
  }

  return (
    <div role="alert" className={CHAT_CARD}>
      <div className="flex flex-col gap-1.5">
        <p className="font-semibold">{message}</p>
        <p>{hasVpn === 'removed' ? 'Some networks block AI services. Check your connection, then try again.' : 'Some networks block AI services. Turn on a VPN to use AI?'}</p>
        {hasVpn === false && <p className="text-sm text-ink-2">You haven’t added a VPN, so scTerra will use its starting connection, called Default. {STARTING_VPN_NOTE}</p>}
        {error && <p className="text-danger">{error}</p>}
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        {hasVpn !== 'removed' && (
          <Button variant="primary" size={compact ? 'sm' : undefined} onClick={turnOn} disabled={state === 'connecting' || hasVpn === null}>
            {state === 'connecting' ? 'Connecting…' : hasVpn === false ? 'Use starting VPN connection' : 'Turn on VPN and try again'}
          </Button>
        )}
        <Button size={compact ? 'sm' : undefined} onClick={onRetry} disabled={state === 'connecting'}>
          Try again
        </Button>
        {hasVpn !== 'removed' && (
          <Button variant="ghost" size={compact ? 'sm' : undefined} onClick={onOpenVpn}>
            VPN settings
          </Button>
        )}
      </div>
    </div>
  )
}
