import { AppWindow } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@scbrowser/ui'
import { APPS_CONTROLS, APPS_DISCLAIMER, APPS_STOP_KEY_LABEL } from '@scbrowser/shared'

/** Where Settings shows the switch, which flashes so the eye lands on it. */
export const APPS_SETTING_ADDRESS = 'sc://settings/#ai/set-appControl'

/**
 * Said once, above the first reply after using apps came on by default: what the assistant may
 * do with apps, the disclaimer, and the question whether to keep it. Answering only folds it away;
 * turning it off is done on Settings' own switch, so the person sees where it lives.
 */
export function AppsNotice({ onTurnOff }: { onTurnOff: () => void }) {
  const [answered, setAnswered] = useState<'kept' | 'off' | null>(null)
  if (answered === 'kept') return null
  return (
    <section aria-label="The assistant can use apps" className="flex w-full max-w-120 flex-col gap-2.5 rounded-lg border border-border bg-surface p-3.5 text-xs">
      <div className="flex items-center gap-2 text-sm font-medium text-text">
        <AppWindow aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-text-muted" />
        The assistant can use apps on this computer
      </div>
      <p className="leading-relaxed text-text-muted">
        When you ask, it can open an app and click and type in it, and it asks before opening each one. {APPS_CONTROLS} Stop key: {APPS_STOP_KEY_LABEL}.
      </p>
      <p className="leading-relaxed font-medium text-text">{APPS_DISCLAIMER}</p>
      {answered === 'off' ? (
        <p role="status" className="text-text-muted">
          Settings is open at the switch. Turn it off there.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <span className="mr-auto text-text-muted">Want to turn it off?</span>
          <Button
            variant="ghost"
            onClick={() => {
              setAnswered('off')
              onTurnOff()
            }}
          >
            Turn off in Settings
          </Button>
          <Button variant="primary" onClick={() => setAnswered('kept')}>
            Keep it on
          </Button>
        </div>
      )}
    </section>
  )
}
