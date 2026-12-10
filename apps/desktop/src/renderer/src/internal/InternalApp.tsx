import { Activity, AlarmClock, Archive, Bookmark, BookMarked, Bot, Download, Eye, FlaskConical, Globe, Highlighter, History, KeyRound, MessageCircle, Newspaper, Settings, ShieldBan, SquareTerminal, type LucideIcon } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { cx, TooltipProvider } from '@scbrowser/ui'
import type { InternalPage } from '@scbrowser/shared'
import { applyPerformance, applyTint } from './api'
import { PageActionsSlot, PageHeader } from './PageHeader'
import { openSettingsGroup, SETTINGS_GROUPS, useSettingsGroup, useSettingsSearching } from './settingsGroups'
import { useVpnInstalled } from './VpnInstall'
const AiPage = lazy(() => import('./pages/AiPage').then((m) => ({ default: m.AiPage })))
const AssistantPage = lazy(() => import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage })))
const BookmarksPage = lazy(() => import('./pages/BookmarksPage').then((m) => ({ default: m.BookmarksPage })))
const DownloadsPage = lazy(() => import('./pages/DownloadsPage').then((m) => ({ default: m.DownloadsPage })))
const FlagsPage = lazy(() => import('./pages/FlagsPage').then((m) => ({ default: m.FlagsPage })))
const HistoryPage = lazy(() => import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })))
const BlockedPage = lazy(() => import('./pages/BlockedPage').then((m) => ({ default: m.BlockedPage })))
const BlockerPage = lazy(() => import('./pages/BlockerPage').then((m) => ({ default: m.BlockerPage })))
const NewTabPage = lazy(() => import('./pages/NewTabPage').then((m) => ({ default: m.NewTabPage })))
const PasswordsPage = lazy(() => import('./pages/PasswordsPage').then((m) => ({ default: m.PasswordsPage })))
const PdfPage = lazy(() => import('./pages/PdfPage').then((m) => ({ default: m.PdfPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })))
const VpnPage = lazy(() => import('./pages/VpnPage').then((m) => ({ default: m.VpnPage })))
const ArchivePage = lazy(() => import('./pages/ArchivePage').then((m) => ({ default: m.ArchivePage })))
const WatchingPage = lazy(() => import('./pages/WatchingPage').then((m) => ({ default: m.WatchingPage })))
const HighlightsPage = lazy(() => import('./pages/HighlightsPage').then((m) => ({ default: m.HighlightsPage })))
const ReadingPage = lazy(() => import('./pages/ReadingPage').then((m) => ({ default: m.ReadingPage })))
const BriefsPage = lazy(() => import('./pages/BriefsPage').then((m) => ({ default: m.BriefsPage })))
const FocusPage = lazy(() => import('./pages/FocusPage').then((m) => ({ default: m.FocusPage })))
const WelcomePage = lazy(() => import('./welcome/WelcomePage').then((m) => ({ default: m.WelcomePage })))
const MarkupPage = lazy(() => import('./pages/MarkupPage').then((m) => ({ default: m.MarkupPage })))
const TerminalPage = lazy(() => import('./pages/TerminalPage').then((m) => ({ default: m.TerminalPage })))

/** `bare` pages draw their own heading; `wide` ones use more of the window. `summary` is the line under the heading. */
const pages: Record<InternalPage, { title: string; icon: LucideIcon; component: ComponentType; bare?: boolean; wide?: boolean; summary?: string }> = {
  settings: { title: 'Settings', icon: Settings, component: SettingsPage, bare: true },
  ai: { title: 'AI', icon: Bot, component: AiPage, summary: 'Use your own key, a model running on this computer, or scTerra AI where it’s offered. Page text is only sent when you ask the assistant something with the page attached.' },
  assistant: { title: 'Assistant', icon: MessageCircle, component: AssistantPage },
  history: { title: 'History', icon: History, component: HistoryPage, summary: 'Every page you’ve visited, kept on this device.' },
  bookmarks: { title: 'Bookmarks', icon: Bookmark, component: BookmarksPage, summary: 'Pages you’ve saved, in folders of your own.' },
  passwords: { title: 'Passwords', icon: KeyRound, component: PasswordsPage, summary: 'Logins, two-step codes and addresses, sealed on this computer and filled only where they belong.' },
  downloads: { title: 'Downloads', icon: Download, component: DownloadsPage, summary: 'Files you’ve downloaded, newest first.' },
  blocker: { title: 'Site blocker', icon: ShieldBan, component: BlockerPage, summary: 'Keep distracting sites closed, all day or at the hours you choose.' },
  vpn: { title: 'VPN', icon: Globe, component: VpnPage, summary: 'Send scTerra’s traffic, or the whole computer’s, through a connection you add.' },
  tasks: { title: 'Task Manager', icon: Activity, component: TasksPage, summary: 'What each part of scTerra is using. End a tab that’s stuck.' },
  reading: { title: 'Reading list', icon: BookMarked, component: ReadingPage, summary: 'Pages saved to read later. Opening one marks it read.' },
  highlights: { title: 'Highlights', icon: Highlighter, component: HighlightsPage, summary: 'Words you’ve highlighted on pages, with your notes on them.' },
  watching: { title: 'Watched pages', icon: Eye, component: WatchingPage, summary: 'Pages scTerra checks for changes, and what changed on them.' },
  archive: { title: 'Archived tabs', icon: Archive, component: ArchivePage, summary: 'Saved tab sets, and tabs put away or snoozed, ready to open again.' },
  briefs: { title: 'AI Briefs', icon: Newspaper, component: BriefsPage, bare: true },
  focus: { title: 'Focus timer', icon: AlarmClock, component: FocusPage, bare: true, wide: true },
  flags: { title: 'Flags', icon: FlaskConical, component: FlagsPage, summary: 'Experimental switches and a few for fun. They may cause problems, and take effect after a restart.' },
  // Drawn by itself, the whole tab (see InternalPage); listed here for the sidebar.
  terminal: { title: 'scTerminal', icon: SquareTerminal, component: TerminalPage, bare: true }
}

/** The sidebar in quiet labelled sections. The rarely needed ones sit apart at the bottom. */
const NAV: { label: string | null; pages: InternalPage[] }[] = [
  { label: null, pages: ['settings'] },
  { label: 'Library', pages: ['history', 'bookmarks', 'downloads', 'reading', 'highlights', 'watching', 'archive'] },
  { label: 'AI', pages: ['assistant', 'briefs', 'ai'] },
  { label: 'Focus', pages: ['focus', 'blocker'] },
  { label: 'Privacy', pages: ['passwords', 'vpn'] }
]
const NAV_ADVANCED: InternalPage[] = ['terminal', 'tasks', 'flags']

/** The sidebar section a page sits in, shown above its heading. */
function pageSection(page: InternalPage): string | null {
  return NAV.find(({ pages: section }) => section.includes(page))?.label ?? (NAV_ADVANCED.includes(page) ? 'Advanced' : null)
}

function NavLink({ page, current }: { page: InternalPage; current: InternalPage }) {
  const { title, icon: Icon } = pages[page]
  return (
    <>
      <a
        href={`sc://${page}/`}
        aria-label={title}
        title={title}
        aria-current={page === current ? 'page' : undefined}
        // Settings open shows its pages under it; the page picked there is the one marked, not Settings too.
        // The open page is in the accent, as theme.html marks it. Narrow, Settings' own pages are hidden, so it is marked itself.
        className={cx('flex h-8 shrink-0 items-center gap-2.5 rounded-md px-2.5 transition-colors', page === current ? (page === 'settings' ? 'font-medium text-text hover:bg-surface-hover max-[720px]:bg-surface-active max-[720px]:text-link' : 'bg-surface-active font-medium text-link') : 'text-text-muted hover:bg-surface-hover hover:text-text')}
      >
        <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0" />
        <span className="truncate max-[720px]:sr-only">{title}</span>
      </a>
      {page === 'settings' && current === 'settings' && <SettingsSections />}
    </>
  )
}

/**
 * Each page is loaded only when it's shown, so a new tab doesn't parse the PDF viewer, the assistant
 * and every other page as well. That keeps each sc:// tab's memory down.
 */
export function InternalApp() {
  return (
    <Suspense fallback={null}>
      <InternalPage />
    </Suspense>
  )
}

function InternalPage() {
  // Terra Code moved into the assistant. Old bookmarks and restored tabs still come here.
  if (location.host === 'code') {
    location.replace('sc://assistant/?mode=code')
    return null
  }
  if (location.host === 'blocked') return <BlockedPage />
  if (location.host === 'pdf') return <PdfPage />
  if (location.host === 'welcome') return <WelcomePage />
  if (location.host === 'markup') return <MarkupPage />
  // A terminal wants the whole tab, with no sidebar beside it.
  if (location.host === 'terminal')
    return (
      <TooltipProvider>
        <WithAccent>
          <TerminalPage />
        </WithAccent>
      </TooltipProvider>
    )
  return location.host === 'newtab' ? (
    <TooltipProvider>
      <NewTabPage />
    </TooltipProvider>
  ) : (
    <PageFrame />
  )
}

/** The person's accent colour and Performance Mode, for a page drawn without PageFrame. */
function WithAccent({ children }: { children: ReactNode }) {
  useEffect(() => {
    void window.scbInternal.invoke('settings:get').then(({ accent, accentTint, performanceMode }) => {
      document.documentElement.dataset.accent = accent
      applyTint(accentTint)
      applyPerformance(performanceMode)
    })
  }, [])
  return <>{children}</>
}

/** The pages of Settings, listed under its entry in the sidebar. */
function SettingsSections() {
  const group = useSettingsGroup()
  // While searching, results come from every page, so none of them is the current one.
  const current = useSettingsSearching() ? null : group
  return (
    <div className="mb-1 ml-[1.1rem] flex flex-col gap-px border-l border-border pl-1.5 max-[720px]:hidden">
      {SETTINGS_GROUPS.map(({ id, title, icon: Icon }) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={id === current ? 'page' : undefined}
          className={cx('flex h-7 items-center gap-2 rounded-md px-2 text-left text-xs transition-colors hover:bg-surface-hover hover:text-text', id === current ? 'bg-surface-active font-medium text-link hover:text-link' : 'text-text-muted')}
          onClick={(event) => {
            event.preventDefault()
            openSettingsGroup(id)
          }}
        >
          <Icon aria-hidden size={13} strokeWidth={1.75} className="shrink-0 opacity-75" />
          <span className="truncate">{title}</span>
        </a>
      ))}
    </div>
  )
}

function PageFrame() {
  const current = (location.host in pages ? location.host : 'settings') as InternalPage
  const { title, component: Page, bare, wide, summary } = pages[current]
  // The header's buttons are drawn by the page, into this spot (PageActions).
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  // After "Remove VPN" its page leaves the sidebar, unless it's the one open, which offers Install VPN.
  const vpnInstalled = useVpnInstalled()
  const shown = (page: InternalPage) => page !== 'vpn' || vpnInstalled !== false || current === 'vpn'

  useEffect(() => {
    document.title = title
  }, [title])

  useEffect(() => {
    void window.scbInternal.invoke('settings:get').then(({ accent, accentTint, performanceMode }) => {
      document.documentElement.dataset.accent = accent
      applyTint(accentTint)
      applyPerformance(performanceMode)
    })
  }, [])

  return (
    <TooltipProvider>
      <div className="flex h-full">
        {/* The assistant wants the width, and has its own way back to Settings. */}
        {current !== 'assistant' && <nav aria-label="Browser pages" className="sc-scroll-quiet flex w-56 shrink-0 flex-col overflow-y-auto border-r border-border bg-surface px-2.5 py-3 text-sm [scrollbar-width:thin] max-[720px]:w-14 max-[720px]:px-2">
          {NAV.map(({ label, pages: section }) => (
            <div key={section[0]} className="flex shrink-0 flex-col gap-px">
              {label && <h2 className="px-2.5 pt-4 pb-1.5 text-xs font-medium text-text-faint max-[720px]:sr-only">{label}</h2>}
              {section.filter(shown).map((page) => (
                <NavLink key={page} page={page} current={current} />
              ))}
            </div>
          ))}
          <div className="mt-auto flex shrink-0 flex-col gap-px pt-3.5">
            {NAV_ADVANCED.map((page) => (
              <NavLink key={page} page={page} current={current} />
            ))}
          </div>
        </nav>}
        {current === 'assistant' ? (
          <main className="min-w-0 flex-1">
            <Page />
          </main>
        ) : (
          // A steady gutter, so a page doesn't shift sideways when it's long enough to scroll.
          <main className="sc-scroll-quiet min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] [scrollbar-width:thin]">
            <div className={cx('mx-auto flex flex-col gap-6 px-12 pt-9 pb-14 max-[720px]:px-5 max-[720px]:py-6', wide ? 'max-w-280' : 'max-w-200')}>
              {!bare && <PageHeader section={pageSection(current) === title ? null : pageSection(current)} title={title} summary={summary} actions={<div ref={setActions} className="flex shrink-0 flex-wrap items-center gap-2 empty:hidden" />} />}
              <PageActionsSlot.Provider value={actions}>
                <Page />
              </PageActionsSlot.Provider>
            </div>
          </main>
        )}
      </div>
    </TooltipProvider>
  )
}
