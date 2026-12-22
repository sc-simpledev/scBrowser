import { Layers } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Chip, cx } from '@scbrowser/ui'
import type { PickableTab } from '../../shared/TabPicker'
import { siteLabel } from '../../shared/urls'
import { COWORK_STARTERS } from '@scbrowser/shared'
import { LIST, ON_HOVER, ROW, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { SiteTile } from '../SiteTile'

/** By the clock on this computer, in the new tab page's words. */
export function greeting(hour = new Date().getHours()): string {
  return hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

type Topic = 'do' | 'files' | 'write' | 'learn' | 'plan' | 'code'

/** Starters, each a sentence to finish rather than a question sent for you. `code` ones can switch to Terra Code instead. */
interface Idea {
  label: string
  text?: string
  code?: true
  /** Works in a folder of the person's, which is asked for first. */
  folder?: true
}

const TOPICS: { id: Topic; label: string; ideas?: Idea[] }[] = [
  {
    // Jobs in the browser, which the chat's tools carry out with a plan, asking as the mode under the box says.
    id: 'do',
    label: 'Get it done',
    ideas: [
      { label: 'Tidy my tabs', text: 'Look through my open tabs, group them by topic, and tell me which look finished with' },
      { label: 'Compare my open tabs', text: 'Compare what my open tabs are about in a table, by ' },
      { label: 'Find and open the best pages', text: 'Find the three best pages about this and open them in tabs: ' },
      { label: 'Save tabs to read later', text: 'Add the tabs I have open about this to my reading list: ' },
      { label: 'Plan a trip into a document', text: 'Plan a trip into a document I can keep, with links: ' }
    ]
  },
  {
    // Jobs on the person's own files (Cowork in the chat): a folder is picked first.
    id: 'files',
    label: 'Files',
    ideas: COWORK_STARTERS.map((starter) => ({ label: starter.label, text: starter.prompt, folder: true as const }))
  },
  {
    id: 'write',
    label: 'Write',
    ideas: [
      { label: 'Write a reply', text: 'Write a short, polite reply to this message: ' },
      { label: 'Make it sound friendlier', text: 'Rewrite this so it sounds warmer and friendlier: ' },
      { label: 'Draft an email', text: 'Draft a clear, short email about ' },
      { label: 'Check my writing', text: 'Check this for mistakes, and say what you changed: ' }
    ]
  },
  {
    id: 'learn',
    label: 'Learn',
    ideas: [
      { label: 'Explain something simply', text: 'Explain this simply, as if to someone new to it: ' },
      { label: 'Teach me the basics', text: 'Teach me the basics of ' },
      { label: 'Quiz me', text: 'Quiz me with five questions, one at a time, on ' },
      { label: 'What to read next', text: 'Suggest what I should read next to understand ' }
    ]
  },
  {
    id: 'plan',
    label: 'Plan',
    ideas: [
      { label: 'Plan my week', text: 'Help me plan my week. Here’s what I have on: ' },
      { label: 'Compare two options', text: 'Compare these two options and tell me which suits me better: ' },
      { label: 'Make a checklist', text: 'Make a checklist for ' },
      { label: 'Break a goal into steps', text: 'Break this goal into small steps I can start today: ' }
    ]
  },
  {
    id: 'code',
    label: 'Code',
    ideas: [
      { label: 'Build a web page', text: 'Make a web page that ' },
      { label: 'Write a small script', text: 'Write a small script that ' },
      { label: 'Work on a folder with Terra Code', code: true }
    ]
  }
]

/**
 * What the chat shows under its box before a conversation starts: the ways to start as a row of chips,
 * and what the picked one offers as rows below. Open tabs come first when there are any; recent chats
 * are the sidebar's, so they aren't listed twice.
 */
export function ChatStart({
  loadTabs,
  picked,
  onAskTab,
  onStarter,
  onReport,
  onCode,
  onResearch,
  folder,
  onFolderStarter
}: {
  loadTabs: () => Promise<PickableTab[]>
  /** Tabs already going with the message, which aren't offered again. */
  picked: number[]
  onAskTab: (tab: PickableTab, summarise: boolean) => void
  onStarter: (text: string) => void
  onReport: () => void
  onCode: () => void
  /** Picks several tabs for one report on them. */
  onResearch: () => void
  /** The folder already handed to the chat, by name, which a folder starter uses. */
  folder?: string | null
  /** A folder starter: picks a folder if none is set, then puts its words in the box. */
  onFolderStarter?: (text: string) => void
}) {
  const [open, setOpen] = useState<PickableTab[]>([])
  const [topic, setTopic] = useState<Topic | null>(null)
  useEffect(() => void loadTabs().then(setOpen), [loadTabs])
  const tabs = open.filter((tab) => /^https?:/i.test(tab.url) && !picked.includes(tab.id)).slice(-4).reverse()
  // With no tabs to ask about, the first topic shows, so there's always something to press.
  const shown = topic ?? (tabs.length > 0 ? null : 'do')
  const chosen = TOPICS.find((one) => one.id === shown)
  const title = chosen ? (chosen.id === 'files' ? (folder ? `Work with files in ${folder}` : 'Work with files: pick a folder first') : chosen.label) : 'Ask about a tab'

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="group" aria-label="Ways to start" className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {tabs.length > 0 && (
            <Chip on={shown === null} className="text-sm!" onClick={() => setTopic(null)}>
              Your tabs
            </Chip>
          )}
          {TOPICS.map(({ id, label }) => (
            <Chip key={id} on={shown === id} className="text-sm!" onClick={() => setTopic(topic === id && tabs.length > 0 ? null : id)}>
              {label}
            </Chip>
          ))}
        </div>
        <Button size="sm" onClick={onReport}>
          Make a report
        </Button>
      </div>
      <section aria-label={title}>
        <ul className={cx(LIST, '-mx-2')}>
          {chosen?.ideas
            ? chosen.ideas.map((idea) => (
                <li key={idea.label}>
                  <button
                    type="button"
                    className={cx(ROW, 'min-h-11! w-full text-left')}
                    onClick={() => {
                      // Picked, it goes back to the tabs.
                      setTopic(null)
                      if (idea.code) onCode()
                      else if (idea.folder && onFolderStarter) onFolderStarter(idea.text ?? '')
                      else onStarter(idea.text ?? '')
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{idea.label}</span>
                  </button>
                </li>
              ))
            : tabs.map((tab) => (
                <li key={tab.id} className={ROW}>
                  <SiteTile name={tab.title || siteLabel(tab.url)} />
                  <span className={ROW_TEXT}>
                    <button type="button" className={cx(ROW_TITLE, ROW_LINK, 'max-w-full text-left')} title="Add it to your message" onClick={() => onAskTab(tab, false)}>
                      {tab.title || siteLabel(tab.url)}
                    </button>
                    <span className={ROW_META}>{siteLabel(tab.url)}</span>
                  </span>
                  <span className={ON_HOVER}>
                    <Button size="sm" variant="ghost" aria-label={`Summarise ${tab.title || siteLabel(tab.url)}`} onClick={() => onAskTab(tab, true)}>
                      Summarise
                    </Button>
                  </span>
                </li>
              ))}
          {!chosen && tabs.length > 1 && (
            <li>
              <button type="button" className={cx(ROW, 'min-h-11! w-full text-left')} onClick={onResearch}>
                <span className="grid size-8 shrink-0 place-items-center">
                  <Layers aria-hidden size={18} className="text-ink-nav" />
                </span>
                <span className="min-w-0 flex-1 truncate">Research several tabs together</span>
              </button>
            </li>
          )}
        </ul>
      </section>
    </div>
  )
}
