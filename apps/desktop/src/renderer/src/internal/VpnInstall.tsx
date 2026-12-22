import { useEffect, useState } from 'react'
import { Button, Switch } from '@scbrowser/ui'
import { api } from './api'
import { ConfirmButton } from './ConfirmButton'
import { Card } from './Card'
import { EmptyState } from './EmptyState'

/** Fired on the page after "Remove VPN" or "Install VPN", so the sidebar can follow without a reload. */
export const VPN_INSTALLED_EVENT = 'sc-vpn-installed'

export function setVpnInstalled(installed: boolean, forget = false): Promise<void> {
  const done = installed ? api().invoke('vpn:install') : api().invoke('vpn:uninstall', forget)
  return done.then(() => {
    window.dispatchEvent(new CustomEvent(VPN_INSTALLED_EVENT, { detail: installed }))
  })
}

/** Whether the VPN is installed, following "Remove VPN" and "Install VPN" on this page. Null while unknown. */
export function useVpnInstalled(): boolean | null {
  const [installed, setInstalled] = useState<boolean | null>(null)
  useEffect(() => {
    void api()
      .invoke('settings:get')
      .then(({ vpnInstalled }) => setInstalled(vpnInstalled))
    const follow = (event: Event) => setInstalled((event as CustomEvent<boolean>).detail)
    window.addEventListener(VPN_INSTALLED_EVENT, follow)
    return () => window.removeEventListener(VPN_INSTALLED_EVENT, follow)
  }, [])
  return installed
}

/** What sc://vpn shows once the VPN is removed. */
export function VpnRemoved({ onInstalled }: { onInstalled: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <section aria-label="VPN removed">
      <EmptyState
        action={
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void setVpnInstalled(true)
                .then(onInstalled)
                .finally(() => setBusy(false))
            }}
          >
            {busy ? 'Installing…' : 'Install VPN'}
          </Button>
        }
      >
        The VPN is removed. Its button, menu rows and Xray core are switched off, and nothing goes through it. Install it again to bring it all back, with any connections you kept.
      </EmptyState>
    </section>
  )
}

/** The end of sc://vpn: takes the VPN away entirely, for anyone who doesn't want it. */
export function RemoveVpn({ onRemoved }: { onRemoved: () => void }) {
  const [forget, setForget] = useState(false)
  return (
    <Card plain title="Remove VPN" description="Turns it off, stops Xray, and hides the VPN button, menu rows and this page’s settings. Install VPN brings it back." flush>
      <label className="flex min-h-14 items-center justify-between gap-6">
        Also delete my saved connections
        <Switch label="Also delete my saved connections" checked={forget} onChange={setForget} />
      </label>
      <ConfirmButton className="self-start" confirmLabel="Remove the VPN?" onConfirm={() => void setVpnInstalled(false, forget).then(onRemoved)}>
        Remove VPN
      </ConfirmButton>
    </Card>
  )
}
