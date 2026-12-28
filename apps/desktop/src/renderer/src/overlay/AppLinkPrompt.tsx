import { ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Checkbox } from '@scbrowser/ui'
import { APP_LINK_POPUP, type AppLinkPromptState } from '@scbrowser/shared'
import { useQuestion } from './useQuestion'

/** Long enough that a click meant for the page underneath can't land on Open. */
const ARM_DELAY_MS = 500

/** Everything but the app's name comes from the link, so it's only ever shown as text. */
export function AppLinkPrompt({ prompt, x, y }: { prompt: AppLinkPromptState; x: number; y: number }) {
  const [always, setAlways] = useState(false)
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), ARM_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  const answer = (choice: 'open' | 'always' | 'cancel') => void window.scbOverlay.invoke('overlay:app-link-answer', choice)
  const question = useQuestion(() => answer('cancel'))
  return (
    <div
      {...question}
      role="alertdialog"
      aria-label="Open in another app"
      className="sc-popup sc-tooltip absolute flex flex-col justify-between gap-2 p-4 outline-none"
      style={{ left: x, top: y, width: APP_LINK_POPUP.width, height: APP_LINK_POPUP.height }}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <ExternalLink aria-hidden size={18} className="mt-0.5 shrink-0 text-ink-nav" />
        <div className="min-w-0">
          <div className="line-clamp-2 leading-tight font-semibold [overflow-wrap:anywhere]">{prompt.host ? `${prompt.host} wants to open ${prompt.appName}` : `Open ${prompt.appName}?`}</div>
          <div className="truncate text-xs text-ink-2" title={prompt.url}>
            {prompt.url}
          </div>
        </div>
      </div>
      {prompt.host && (
        <Checkbox checked={always} onChange={setAlways}>
          Always allow {prompt.scheme}: links from this site
        </Checkbox>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" onClick={() => answer('cancel')}>Cancel</Button>
        <Button size="sm" variant="primary" disabled={!armed} onClick={() => answer(always ? 'always' : 'open')}>
          Open
        </Button>
      </div>
    </div>
  )
}
