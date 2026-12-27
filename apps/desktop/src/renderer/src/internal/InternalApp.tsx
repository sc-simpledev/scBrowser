import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { cx, Icon, LogoMark, TooltipProvider, type IconName } from '@scbrowser/ui'
import type { InternalPage } from '@scbrowser/shared'
import { applyPerformance, applyTint } from './api'
import { PageActionsSlot, PageHeader } from './PageHeader'
import { openSettingsGroup, SETTINGS_GROUPS, useSettingsGroup, useSettingsSearching } from './settingsGroups'
import { useVpnInstalled } from './VpnInstall'
const AiPage = lazy(() => import('./pages/AiPage').then((m) => ({ default: m.AiPage })))
const AssistantPage = lazy(() => import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage })))
const BookmarksPage = lazy(() => import('./pages/BookmarksPage').then((m) => ({ default: m.BookmarksPage })))
const DownloadsPage = lazy(() => import('./pages/DownloadsPage').then((m) => ({ default: m.DownloadsPage })))
const FocusStatsPage = lazy(() => import('./pages/FocusStatsPage').then((m) => ({ default: m.FocusStatsPage })))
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

/**
 * `bare` pages draw their own heading; `wide` ones use more of the window. `summary` is the line under
 * the heading, only for what someone needs to know first: where things are kept, and what is sent.
 */
const pages: Record<InternalPage, { title: string; icon: IconName; component: ComponentType; bare?: boolean; wide?: boolean; summary?: string }> = {
  settings: { title: 'Settings', icon: 'settings', component: SettingsPage, bare: true },
  ai: { title: 'AI setup', icon: 'ai', component: AiPage, summary: 'Page text is only sent when you ask the assistant something with the page attached.' },
  assistant: { title: 'Assistant', icon: 'assistant', component: AssistantPage },
  history: { title: 'History', icon: 'history', component: HistoryPage },
  bookmarks: { title: 'Bookmarks', icon: 'bookmarks', component: BookmarksPage },
  passwords: { title: 'Passwords', icon: 'passwords', component: PasswordsPage, summary: 'Sealed on this computer, and filled only on the site each one belongs to.' },
  downloads: { title: 'Downloads', icon: 'downloads', component: DownloadsPage },
  blocker: { title: 'Site blocker', icon: 'blocker', component: BlockerPage },
  vpn: { title: 'VPN', icon: 'vpn', component: VpnPage },
  tasks: { title: 'Task Manager', icon: 'processes', component: TasksPage },
  reading: { title: 'Reading list', icon: 'reading', component: ReadingPage },
  highlights: { title: 'Highlights', icon: 'highlights', component: HighlightsPage },
  watching: { title: 'Watched pages', icon: 'watching', component: WatchingPage },
  archive: { title: 'Archived tabs', icon: 'archive', component: ArchivePage },
  briefs: { title: 'Briefs', icon: 'briefs', component: BriefsPage, bare: true },
  focus: { title: 'Focus timer', icon: 'timer', component: FocusPage, bare: true, wide: true },
  stats: { title: 'Focus stats', icon: 'stats', component: FocusStatsPage, wide: true },
  flags: { title: 'Flags', icon: 'flags', component: FlagsPage, summary: 'Experiments, and a few for fun. They may cause problems, and most take effect after a restart.' },
  // Drawn by itself, the whole tab (see InternalPage); listed here for the sidebar.
  terminal: { title: 'scTerminal', icon: 'terminal', component: TerminalPage, bare: true }
}

/** The sidebar in quiet labelled sections. scTerra's own tools sit apart at the bottom. */
const NAV: { label: string | null; pages: InternalPage[] }[] = [
  { label: null, pages: ['settings'] },
  { label: 'Library', pages: ['history', 'bookmarks', 'downloads', 'reading', 'highlights', 'watching', 'archive'] },
  { label: 'AI', pages: ['assistant', 'briefs', 'ai'] },
  { label: 'Focus', pages: ['focus', 'stats', 'blocker'] },
  { label: 'Privacy', pages: ['passwords', 'vpn'] }
]
const NAV_TOOLS: InternalPage[] = ['terminal', 'tasks', 'flags']

function NavLink({ page, current }: { page: InternalPage; current: InternalPage }) {
  const { title, icon } = pages[page]
  return (
    <>
      <a
        href={`sc://${page}/`}
        aria-label={title}
        title={title}
        aria-current={page === current ? 'page' : undefined}
        // Settings open shows its pages under it, and the page picked there is the one filled in (`data-parent`, internal.css).
        data-parent={(page === 'settings' && page === current) || undefined}
        className="sc-nav-item shrink-0 max-[720px]:justify-center max-[720px]:px-0"
      >
        <Icon name={icon} />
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
    <div className="flex flex-col pb-1 max-[720px]:hidden">
      {SETTINGS_GROUPS.map(({ id, title }) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={id === current ? 'page' : undefined}
          // Level with the word Settings, so the list reads as its own.
          className="sc-nav-item sc-nav-item--sub"
          onClick={(event) => {
            event.preventDefault()
            openSettingsGroup(id)
          }}
        >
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
        {current !== 'assistant' && (
          // Positioned, as narrow its names are hidden words that would otherwise hang out of it and make the whole page scroll.
          <nav aria-label="Browser pages" className="sc-sidebar sc-scroll-quiet relative shrink-0 overflow-y-auto max-[720px]:w-14 max-[720px]:px-2">
            <div className="sc-sidebar__app shrink-0 max-[720px]:justify-center max-[720px]:px-0">
              <LogoMark />
              <span className="truncate max-[720px]:sr-only">scTerra</span>
            </div>
            {NAV.map(({ label, pages: section }) => (
              <div key={section[0]} className="flex shrink-0 flex-col">
                {/* Narrow, where only icons fit, the gap alone parts the groups. */}
                {label && <p className="sc-nav-label max-[720px]:h-4 max-[720px]:p-0 max-[720px]:text-transparent max-[720px]:select-none">{label}</p>}
                {section.filter(shown).map((page) => (
                  <NavLink key={page} page={page} current={current} />
                ))}
              </div>
            ))}
            <div className="mt-auto flex shrink-0 flex-col pt-6">
              {NAV_TOOLS.map((page) => (
                <NavLink key={page} page={page} current={current} />
              ))}
            </div>
          </nav>
        )}
        {current === 'assistant' ? (
          <main className="min-w-0 flex-1">
            <Page />
          </main>
        ) : (
          // A steady gutter, so a page doesn't shift sideways when it's long enough to scroll.
          <main className="sc-scroll-quiet relative min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] [scrollbar-width:thin]">
            <div className={cx('mx-auto flex flex-col gap-6 px-8 pt-8 pb-14 max-[720px]:px-5 max-[720px]:pt-6', wide ? 'max-w-300' : 'max-w-240')}>
              {!bare && <PageHeader title={title} summary={summary} actions={<div ref={setActions} className="flex flex-wrap items-center gap-2 empty:hidden" />} />}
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
