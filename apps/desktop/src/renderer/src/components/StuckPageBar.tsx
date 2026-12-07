import { CircleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@scbrowser/ui'
import { useActiveTab } from '../state/tabs'

/**
 * Shown over the page when Chromium says the open tab has stopped answering. Restart page starts it
 * again in a new process, keeping its place and history, as closing it and opening it again would.
 */
export function StuckPageBar() {
  const tab = useActiveTab()
  // Wait hides the bar until the page has answered again and then stopped once more.
  const [waiting, setWaiting] = useState<number | null>(null)
  const stuck = !!tab?.unresponsive
  useEffect(() => {
    if (!stuck) setWaiting(null)
  }, [stuck])

  if (!tab || !stuck || waiting === tab.id) return null
  return (
    <div role="alert" className="flex h-11 shrink-0 items-center gap-3 border-b border-border bg-surface px-4 text-sm">
      <CircleAlert className="size-4 shrink-0 text-danger" aria-hidden />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-medium">This page isn’t responding.</span> <span className="text-text-muted">You can wait for it, or start it again where it was.</span>
      </p>
      <Button size="sm" onClick={() => setWaiting(tab.id)}>
        Wait
      </Button>
      <Button size="sm" variant="primary" onClick={() => void window.scb.invoke('tabs:restart', tab.id)}>
        Restart page
      </Button>
    </div>
  )
}
