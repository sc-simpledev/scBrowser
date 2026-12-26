import { chatSite } from '@scbrowser/shared'
import { useApp } from '../../state/app'
import { useAssistant } from '../../state/assistant'

/** The chat site in the assistant's panel now, or null while it's scTerra's own or closed. */
export function useChatSite() {
  const open = useAssistant((s) => s.open)
  // A question sent to scTerra's own assistant, as from a page's menu, brings it back until the panel closes.
  const own = useAssistant((s) => s.ownForNow)
  const site = chatSite(useApp((s) => s.settings.assistantSite))
  return open && !own ? site : null
}
