import { useEffect } from 'react'
import { useAssistant } from '../../state/assistant'
import { ChatSitePanel } from './ChatSitePanel'
import { OwnAssistant } from './OwnAssistant'
import { useChatSite } from './useChatSite'

/** The assistant's side panel: scTerra's own, or a chat site the person picked in its place. */
export function AssistantPanel() {
  const site = useChatSite()
  useEffect(
    () =>
      window.scb.on('ui:assistant-site', () => {
        useAssistant.setState({ ownForNow: false })
      }),
    []
  )
  return (
    <>
      <OwnAssistant hidden={site !== null} />
      {site && <ChatSitePanel key={site.id} site={site} />}
    </>
  )
}
