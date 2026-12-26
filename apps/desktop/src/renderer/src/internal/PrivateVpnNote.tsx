import { useEffect, useState } from 'react'
import { Button, Icon, Notice } from '@scbrowser/ui'
import type { PrivateVpn } from '@scbrowser/shared'
import { api } from './api'

/** How often a private window's page asks again, as it isn't told when the main window's VPN changes. */
const LOOK_MS = 2000

const words = ({ state, name }: PrivateVpn) =>
  state === 'on'
    ? `Pages here go through your main window’s VPN${name ? ` (${name})` : ''}.`
    : state === 'connecting'
      ? 'Your main window’s VPN is connecting. Pages here go through it once it has.'
      : state === 'off'
        ? 'Your VPN is off, here as well. Turn it on in your main window.'
        : 'The VPN stopped when your main window closed, so pages won’t load here.'

/** In a private window, whether its pages go through the VPN. Nothing for anyone without one. */
export function PrivateVpnNote({ className }: { className?: string }) {
  const [vpn, setVpn] = useState<PrivateVpn | null>(null)
  useEffect(() => {
    const look = () => document.visibilityState === 'visible' && void api().invoke('vpn:private').then(setVpn)
    look()
    const timer = setInterval(look, LOOK_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [])
  if (!vpn) return null
  return (
    <div className={className}>
      <Notice
        icon={<Icon name="vpn" />}
        action={
          vpn.state === 'lost' && (
            <Button size="sm" className="-mr-1.5" onClick={() => void api().invoke('vpn:private-leave').then(() => setVpn(null))}>
              Carry on without it
            </Button>
          )
        }
      >
        {words(vpn)}
      </Notice>
    </div>
  )
}
