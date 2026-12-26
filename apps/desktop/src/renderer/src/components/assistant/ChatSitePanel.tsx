import { ArrowLeft, Maximize2, RotateCw, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, IconButton } from '@scbrowser/ui'
import type { CHAT_SITES, SidebarSiteState } from '@scbrowser/shared'
import { watchPlace } from '../../shared/watchPlace'
import { useAssistant } from '../../state/assistant'
import { PanelName, SizedPanel } from './SizedPanel'

/** A chat site in the assistant's place. Its page is a native view drawn over the empty area here. */
export function ChatSitePanel({ site }: { site: (typeof CHAT_SITES)[number] }) {
  const { close } = useAssistant.getState()
  const [state, setState] = useState<SidebarSiteState | null>(null)
  const [asked, setAsked] = useState(false)
  const slot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const off = window.scb.on('assistant-site:changed', setState)
    void window.scb.invoke('assistant-site:open', site.id).then(() => setAsked(true))
    return () => {
      off()
      void window.scb.invoke('assistant-site:hide', !useAssistant.getState().open)
    }
  }, [site.id])
  useLayoutEffect(() => watchPlace(slot.current!, (rect) => void window.scb.invoke('assistant-site:rect', rect)), [])
  // Asked for again while it's open, such as from a menu: the keys go to it.
  const focusRequest = useAssistant((s) => s.focusRequest)
  const first = useRef(focusRequest)
  useEffect(() => {
    if (focusRequest !== first.current) void window.scb.invoke('assistant-site:open', site.id)
  }, [focusRequest, site.id])
  const act = (action: 'back' | 'reload' | 'open-tab') => void window.scb.invoke('assistant-site:action', action)
  return (
    <SizedPanel label={site.name}>
      <header className="flex h-12 shrink-0 items-center gap-0.5 pr-1.5 pl-4">
        <div className="flex min-w-0 flex-1 items-center">
          <PanelName>{site.name}</PanelName>
        </div>
        <IconButton size="sm" label="Back" disabled={!state?.canGoBack} onClick={() => act('back')}>
          <ArrowLeft size={16} />
        </IconButton>
        <IconButton size="sm" label="Reload" disabled={!state} onClick={() => act('reload')}>
          <RotateCw size={16} className={state?.loading ? 'animate-spin' : undefined} />
        </IconButton>
        <IconButton
          size="sm"
          label="Open in a tab"
          disabled={!state}
          onClick={() => {
            act('open-tab')
            close()
          }}
        >
          <Maximize2 size={16} />
        </IconButton>
        <IconButton size="sm" label="Close assistant" shortcut="Ctrl Shift A" onClick={close}>
          <X size={16} />
        </IconButton>
      </header>
      <div ref={slot} className="relative min-h-0 flex-1">
        {/* Its page crashed, or the site blocker sent it to a tab: nothing is drawn over this any more. */}
        {asked && !state && (
          <div className="flex h-full flex-col items-start justify-center gap-4 px-6 pb-[16vh]">
            <p>{site.name} isn’t open here any more.</p>
            <Button onClick={() => void window.scb.invoke('assistant-site:open', site.id)}>Open it again</Button>
          </div>
        )}
      </div>
    </SizedPanel>
  )
}
