import { useState } from 'react'
import { Button } from '@scbrowser/ui'
import { APPS_CONTROLS, APPS_DISCLAIMER, APPS_STOP_KEY_LABEL } from '@scbrowser/shared'
import { CHAT_CARD } from './chatLook'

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
    <section aria-label="The assistant can use apps" className={CHAT_CARD}>
      <h3>The assistant can use apps on this computer</h3>
      <p>
        When you ask, it can open an app and click and type in it, and it asks before opening each one. {APPS_CONTROLS} Stop key: {APPS_STOP_KEY_LABEL}.
      </p>
      <p className="font-medium">{APPS_DISCLAIMER}</p>
      {answered === 'off' ? (
        <p role="status" className="text-ink-2">
          Settings is open at the switch. Turn it off there.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="primary" onClick={() => setAnswered('kept')}>
            Keep it on
          </Button>
          <Button
            onClick={() => {
              setAnswered('off')
              onTurnOff()
            }}
          >
            Turn off in Settings
          </Button>
        </div>
      )}
    </section>
  )
}
