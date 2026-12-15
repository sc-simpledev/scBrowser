import { ArrowUpRight, Layers, LayoutTemplate } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cx } from '@scbrowser/ui'
import type { PickableTab } from '../../shared/TabPicker'
import { siteLabel } from '../../shared/urls'
import { COWORK_STARTERS } from '@scbrowser/shared'

/** The day, as the page headers put it over their title: "Tuesday 15 December". */
export const today = (date = new Date()) => date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** By the clock on this computer. */
export function greeting(hour = new Date().getHours()): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 18) return 'Good afternoon'
  return 'Good evening'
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

const rowClass = 'group flex min-h-9 w-full items-center gap-3 px-3 text-left transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none'

/**
 * What the chat shows under its box before a conversation starts: one card, as scSpace's are, with
 * the ways to start along its head and what the picked one offers below. Open tabs come first when
 * there are any; recent chats are the sidebar's, so they aren't listed twice.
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
  // With no tabs to ask about, the first topic shows, so the card is never empty.
  const shown = topic ?? (tabs.length > 0 ? null : 'do')
  const chosen = TOPICS.find((one) => one.id === shown)
  const title = chosen ? (chosen.id === 'files' ? (folder ? `Work with files in ${folder}` : 'Work with files: pick a folder first') : chosen.label) : 'Ask about a tab'

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex h-10 items-center gap-2 border-b border-border px-1.5">
        <div role="group" aria-label="Ways to start" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
          {tabs.length > 0 && (
            <button type="button" aria-pressed={shown === null} onClick={() => setTopic(null)} className={topicClass(shown === null)}>
              Your tabs
            </button>
          )}
          {TOPICS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={shown === id} onClick={() => setTopic(topic === id && tabs.length > 0 ? null : id)} className={topicClass(shown === id)}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onReport} className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-text transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring">
          <LayoutTemplate aria-hidden size={13} strokeWidth={1.75} className="text-text-muted" />
          Make a report
        </button>
      </div>
      <section aria-label={title} className="flex flex-col">
        <ul className="flex flex-col divide-y divide-border">
          {chosen?.ideas
            ? chosen.ideas.map((idea) => (
                <li key={idea.label}>
                  <button
                    type="button"
                    className={rowClass}
                    onClick={() => {
                      // Picked, the card goes back to the tabs.
                      setTopic(null)
                      if (idea.code) onCode()
                      else if (idea.folder && onFolderStarter) onFolderStarter(idea.text ?? '')
                      else onStarter(idea.text ?? '')
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate text-sm">{idea.label}</span>
                    <ArrowUpRight aria-hidden size={13} strokeWidth={1.75} className="shrink-0 text-text-faint opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                  </button>
                </li>
              ))
            : tabs.map((tab) => (
                <li key={tab.id} className="relative">
                  <button type="button" className={rowClass} title="Add it to your message" onClick={() => onAskTab(tab, false)}>
                    <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-sm bg-surface-active text-2xs font-semibold text-text-muted uppercase">
                      {(tab.title || siteLabel(tab.url)).trim().charAt(0)}
                    </span>
                    {/* One line a tab: the title, then where it's from, quieter. */}
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span className="truncate text-sm">{tab.title || siteLabel(tab.url)}</span>
                      <span className="shrink-0 truncate text-2xs text-text-faint max-[560px]:hidden">{siteLabel(tab.url)}</span>
                    </span>
                    {/* Room for the button over the row's end. */}
                    <span aria-hidden className="w-18 shrink-0" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Summarise ${tab.title || siteLabel(tab.url)}`}
                    onClick={() => onAskTab(tab, true)}
                    className="absolute top-1/2 right-2 h-7 -translate-y-1/2 rounded-md px-2 text-xs text-text-muted opacity-0 transition-[opacity,background-color] hover:bg-hover hover:text-text focus-visible:opacity-100 [li:hover_&]:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    Summarise
                  </button>
                </li>
              ))}
          {!chosen && tabs.length > 1 && (
            <li>
              <button type="button" className={cx(rowClass, 'text-text-muted hover:text-text')} onClick={onResearch}>
                <Layers aria-hidden size={14} strokeWidth={1.75} className="mx-0.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm">Research several tabs together</span>
              </button>
            </li>
          )}
        </ul>
      </section>
    </div>
  )
}

const topicClass = (on: boolean) =>
  cx(
    'h-7 shrink-0 rounded-md px-2.5 text-xs whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
    on ? 'bg-surface-active font-medium text-text' : 'text-text-muted hover:bg-hover hover:text-text'
  )
