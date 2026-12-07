import { ArrowUpRight, CalendarDays, Code2, GraduationCap, Layers, LayoutTemplate, MessageSquare, PenLine, X, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { cx, IconButton } from '@scbrowser/ui'
import { calendarDaysBetween, isCodeChat, type ChatSummary } from '@scbrowser/shared'
import type { PickableTab } from '../../shared/TabPicker'
import { siteLabel } from '../../shared/urls'

/** By the clock on this computer. */
export function greeting(hour = new Date().getHours()): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 18) return 'Good afternoon'
  return 'Good evening'
}

const when = (time: number) => {
  const days = calendarDaysBetween(time, Date.now())
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

type Topic = 'tabs' | 'write' | 'learn' | 'plan' | 'code'

/** Starters, each a sentence to finish rather than a question sent for you. `code` ones can switch to Terra Code instead. */
interface Idea {
  label: string
  text?: string
  code?: true
}

const TOPICS: { id: Topic; label: string; icon: LucideIcon; ideas?: Idea[] }[] = [
  { id: 'tabs', label: 'Your tabs', icon: Layers },
  {
    id: 'write',
    label: 'Write',
    icon: PenLine,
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
    icon: GraduationCap,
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
    icon: CalendarDays,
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
    icon: Code2,
    ideas: [
      { label: 'Build a web page', text: 'Make a web page that ' },
      { label: 'Write a small script', text: 'Write a small script that ' },
      { label: 'Work on a folder with Terra Code', code: true }
    ]
  }
]

const rowClass = 'group flex min-h-10 w-full items-center gap-3 px-3 text-left transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none'

function Panel({ title, action, onClose, children }: { title: string; action?: ReactNode; onClose?: () => void; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex h-9 items-center gap-2 border-b border-border pr-1.5 pl-3">
        <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-text-muted">{title}</h2>
        {action}
        {onClose && (
          <IconButton size="sm" label="Close" className="size-6!" onClick={onClose}>
            <X size={12} strokeWidth={2} />
          </IconButton>
        )}
      </div>
      <ul className="flex flex-col divide-y divide-border">{children}</ul>
    </section>
  )
}

/**
 * What the chat shows under its box before a conversation starts, as the Claude app does: a row of
 * topics, each opening a few starters, and below them the open tabs to ask about and recent chats.
 */
export function ChatStart({
  chats,
  loadTabs,
  picked,
  onAskTab,
  onStarter,
  onReport,
  onCode,
  onResearch
}: {
  chats: ChatSummary[]
  loadTabs: () => Promise<PickableTab[]>
  /** Tabs already going with the message, which aren't offered again. */
  picked: number[]
  onAskTab: (tab: PickableTab, summarise: boolean) => void
  onStarter: (text: string) => void
  onReport: () => void
  onCode: () => void
  /** Picks several tabs for one report on them. */
  onResearch: () => void
}) {
  const [open, setOpen] = useState<PickableTab[]>([])
  const [topic, setTopic] = useState<Topic | null>(null)
  useEffect(() => void loadTabs().then(setOpen), [loadTabs])
  const tabs = open.filter((tab) => /^https?:/i.test(tab.url) && !picked.includes(tab.id)).slice(-5).reverse()
  const recent = chats.filter((chat) => !isCodeChat(chat.id) && !chat.archived).slice(0, 4)
  const chosen = TOPICS.find((one) => one.id === topic)

  const tabList = (onClose?: () => void) => (
    <Panel
      title="Ask about a tab"
      onClose={onClose}
      action={
        tabs.length > 1 && (
          <button type="button" onClick={onResearch} className="h-6 shrink-0 rounded-md px-2 text-xs text-text-muted transition-colors hover:bg-surface-hover hover:text-text">
            Research several
          </button>
        )
      }
    >
      {tabs.length === 0 && <li className="px-3 py-2.5 text-xs text-text-faint">Open a web page in a tab and it shows here.</li>}
      {tabs.map((tab) => (
        <li key={tab.id} className="relative">
          <button type="button" className={rowClass} title="Add it to your message" onClick={() => onAskTab(tab, false)}>
            <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-sm bg-surface-active text-2xs font-semibold text-text-muted uppercase">
              {(tab.title || siteLabel(tab.url)).trim().charAt(0)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col py-1.5 leading-tight">
              <span className="truncate text-sm">{tab.title || siteLabel(tab.url)}</span>
              <span className="truncate text-2xs text-text-faint">{siteLabel(tab.url)}</span>
            </span>
            {/* Room for the button over the row's end. */}
            <span aria-hidden className="w-18 shrink-0" />
          </button>
          <button
            type="button"
            aria-label={`Summarise ${tab.title || siteLabel(tab.url)}`}
            onClick={() => onAskTab(tab, true)}
            className="absolute top-1/2 right-2 h-7 -translate-y-1/2 rounded-md px-2 text-xs text-text-muted opacity-0 transition-[opacity,background-color] hover:bg-surface-active hover:text-text focus-visible:opacity-100 [li:hover_&]:opacity-100 [@media(hover:none)]:opacity-100"
          >
            Summarise
          </button>
        </li>
      ))}
    </Panel>
  )

  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-label="Ways to start" className="flex flex-wrap justify-center gap-1.5">
        <button type="button" onClick={onReport} className={chipClass(false)}>
          <LayoutTemplate aria-hidden size={14} strokeWidth={1.75} className="text-text-muted" />
          Make a report
        </button>
        {TOPICS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={topic === id} onClick={() => setTopic(topic === id ? null : id)} className={chipClass(topic === id)}>
            <Icon aria-hidden size={14} strokeWidth={1.75} className="text-text-muted" />
            {label}
          </button>
        ))}
      </div>
      {chosen?.id === 'tabs' ? (
        tabList(() => setTopic(null))
      ) : chosen?.ideas ? (
        <Panel title={chosen.label} onClose={() => setTopic(null)}>
          {chosen.ideas.map((idea) => (
            <li key={idea.label}>
              <button
                type="button"
                className={rowClass}
                onClick={() => {
                  // Picked, the list closes, as the Claude app's does.
                  setTopic(null)
                  if (idea.code) onCode()
                  else onStarter(idea.text ?? '')
                }}
              >
                <span className="min-w-0 flex-1 truncate text-sm">{idea.label}</span>
                <ArrowUpRight aria-hidden size={13} strokeWidth={1.75} className="shrink-0 text-text-faint opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            </li>
          ))}
        </Panel>
      ) : (
        (tabs.length > 0 || recent.length > 0) && (
          <div className={cx('grid gap-4', tabs.length > 0 && recent.length > 0 && 'grid-cols-2 max-[760px]:grid-cols-1')}>
            {tabs.length > 0 && tabList()}
            {recent.length > 0 && (
              <Panel title="Recent chats">
                {recent.map((chat) => (
                  <li key={chat.id}>
                    <a href={`sc://assistant/?chat=${encodeURIComponent(chat.id)}`} className={rowClass}>
                      <MessageSquare aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-text-faint" />
                      <span className="min-w-0 flex-1 truncate text-sm">{chat.name ?? chat.title}</span>
                      <span className="shrink-0 text-2xs text-text-faint tabular-nums">{when(chat.updatedAt)}</span>
                    </a>
                  </li>
                ))}
              </Panel>
            )}
          </div>
        )
      )}
    </div>
  )
}

const chipClass = (on: boolean) =>
  cx(
    'flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
    on ? 'border-border-strong bg-surface-active text-text' : 'border-border bg-surface text-text hover:border-border-strong hover:bg-surface-hover'
  )
