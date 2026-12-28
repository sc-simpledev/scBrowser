import { Button, Icon } from '@scbrowser/ui'
import { PASSWORD_POPUP, type PasswordPromptState } from '@scbrowser/shared'
import { useQuestion } from './useQuestion'

const answer = (choice: 'save' | 'never' | 'dismiss') => void window.scbOverlay.invoke('overlay:password-answer', choice)

/** Asked after someone signs in. The password itself stays in the main process. */
export function PasswordPrompt({ prompt, x, y }: { prompt: PasswordPromptState; x: number; y: number }) {
  const question = useQuestion(() => answer('dismiss'))
  return (
    <div {...question} role="dialog" aria-label="Save password" className="sc-popup sc-tooltip absolute flex flex-col gap-2.5 p-4 outline-none" style={{ left: x, top: y, width: PASSWORD_POPUP.width, height: PASSWORD_POPUP.height }}>
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon name="passwords" className="mt-0.5 text-ink-nav" />
        <div className="min-w-0">
          <div className="truncate font-semibold">{prompt.update ? 'Update the saved password?' : 'Save this password?'}</div>
          <div className="truncate text-xs text-ink-2">
            {prompt.host}
            {prompt.username && ` · ${prompt.username}`}
          </div>
        </div>
      </div>
      <div className="mt-auto flex justify-end gap-1.5">
        {!prompt.update && !prompt.needs && (
          <Button size="sm" variant="ghost" onClick={() => answer('never')}>
            Never here
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => answer('dismiss')}>
          Not now
        </Button>
        <Button size="sm" variant="primary" onClick={() => answer('save')}>
          {prompt.needs === 'unlock' ? 'Unlock and save' : prompt.needs === 'setup' ? 'Set up and save' : prompt.update ? 'Update' : 'Save'}
        </Button>
      </div>
    </div>
  )
}
