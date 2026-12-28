import { lazy, Suspense, useEffect, useState, type ComponentType, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { cx, Icon, LogoMark, Menu, MenuItem, TooltipProvider, useMark, type IconName } from '@scbrowser/ui'
import type { InternalPage } from '@scbrowser/shared'
import { api } from './api'
import { EmptyState } from './EmptyState'
import { PageActionsSlot, PageHeader } from './PageHeader'
import { designGroups } from './designGroups'
import { useKeepFocus } from './keepFocus'
import { focusTitle, navLinks, useNavKeys } from './navKeys'
import { useOpenPart, type PageParts } from './pageGroups'
import { isOldAppearance, settingsGroups } from './settingsGroups'
import { useVpnInstalled } from './VpnInstall'
const AiPage = lazy(() => import('./pages/AiPage').then((m) => ({ default: m.AiPage })))
const AssistantPage = lazy(() => import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage })))
const BookmarksPage = lazy(() => import('./pages/BookmarksPage').then((m) => ({ default: m.BookmarksPage })))
const DesignPage = lazy(() => import('./pages/DesignPage').then((m) => ({ default: m.DesignPage })))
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
  design: { title: 'Design', icon: 'design', component: DesignPage, bare: true },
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

/** Pages a private window has nothing for (browserCore.ts), and what they say there. */
const NOT_PRIVATE: Partial<Record<InternalPage, string>> = {
  reading: 'Private windows don’t keep a reading list.',
  highlights: 'Private windows don’t keep highlights.',
  watching: 'Private windows don’t watch pages.',
  briefs: 'Private windows don’t keep briefs.',
  focus: 'The focus timer runs in your other windows, not in a private one.',
  stats: 'The focus timer runs in your other windows, not in a private one.'
}

/** The sidebar in quiet labelled sections. scTerra's own tools sit apart at the bottom. */
const NAV: { label: string | null; pages: InternalPage[] }[] = [
  { label: null, pages: ['settings', 'design'] },
  { label: 'Library', pages: ['history', 'bookmarks', 'downloads', 'reading', 'highlights', 'watching', 'archive'] },
  { label: 'AI', pages: ['assistant', 'briefs', 'ai'] },
  { label: 'Focus', pages: ['focus', 'stats', 'blocker'] },
  { label: 'Privacy', pages: ['passwords', 'vpn'] }
]
const NAV_TOOLS: InternalPage[] = ['terminal', 'tasks', 'flags']

/** The pages shown a part at a time, whose parts are listed under them in the sidebar. */
const PARTS: Partial<Record<InternalPage, PageParts>> = { settings: settingsGroups, design: designGroups }

/** What either menu of pages needs: the page open, the part of it open, and which pages there are. */
interface NavProps {
  current: InternalPage
  part: string | null
  shown: (page: InternalPage) => boolean
}

function NavLink({ page, current, part }: { page: InternalPage } & Omit<NavProps, 'shown'>) {
  const { title, icon } = pages[page]
  return (
    <>
      <a
        href={`sc://${page}/`}
        aria-label={title}
        title={title}
        aria-current={page === current ? 'page' : undefined}
        // Settings and Design, open, show their parts under them, and the part picked there is the one filled in (`data-parent`, internal.css).
        data-parent={(page in PARTS && page === current) || undefined}
        className="sc-nav-item shrink-0 slim:justify-center slim:px-0"
      >
        <Icon name={icon} />
        <span className="truncate slim:sr-only">{title}</span>
      </a>
      {page === current && PARTS[page] && <Parts page={page} part={part} />}
    </>
  )
}

/**
 * Each page is loaded only when it's shown, so a new tab doesn't parse the PDF viewer, the assistant
 * and every other page as well. That keeps each sc:// tab's memory down.
 */
export function InternalApp() {
  useKeepFocus()
  return (
    <Suspense fallback={null}>
      <InternalPage />
    </Suspense>
  )
}

/** Settings' Appearance became sc://design in 1.3.0: its address, wherever it was kept, leads there. */
function useOldAppearance() {
  useEffect(() => {
    if (location.host !== 'settings') return
    const leave = () => isOldAppearance(location.hash) && location.replace('sc://design/')
    leave()
    addEventListener('hashchange', leave)
    return () => removeEventListener('hashchange', leave)
  }, [])
}

function InternalPage() {
  useOldAppearance()
  // Terra Code moved into the assistant. Old bookmarks and restored tabs still come here.
  if (location.host === 'code') {
    location.replace('sc://assistant/?mode=code')
    return null
  }
  if (location.host === 'appearance') {
    location.replace(`sc://design/${location.hash}`)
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
        <TerminalPage />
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

/** The parts of Settings or Design: under it in the sidebar, or in a row of their own under the top bar. */
function Parts({ page, part, across = false }: { page: InternalPage; part: string | null; across?: boolean }) {
  const groups = PARTS[page]!
  // In a row of their own they're a list of their own too. Down the side they're part of the one round them.
  const keys = useNavKeys<HTMLDivElement>(true)
  return (
    <div role="group" aria-label={`Parts of ${pages[page].title}`} {...(across && keys)} className={across ? 'flex flex-wrap gap-1 bg-sidebar px-4 pb-2 max-[720px]:hidden' : 'flex flex-col pb-1 slim:hidden'}>
      {groups.list.map(({ id, title }) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={id === part ? 'page' : undefined}
          // Down the side, level with the word above, so the list reads as its own.
          className={cx('sc-nav-item', across ? 'shrink-0' : 'sc-nav-item--sub')}
          onClick={(event) => {
            event.preventDefault()
            groups.open(id)
            // Opened from the keyboard, or by a screen reader. After a press the list keeps the keys, to go on down it.
            if (event.detail === 0) focusTitle()
          }}
        >
          <span className="truncate">{title}</span>
        </a>
      ))}
    </div>
  )
}

/** Every page in a column: names and icons, or icons alone in a narrow window and for whoever picked that at sc://design. */
function SideNav({ current, part, shown }: NavProps) {
  const keys = useNavKeys<HTMLElement>()
  return (
    // Positioned, as narrow its names are hidden words that would otherwise hang out of it and make the whole page scroll.
    <nav aria-label="Browser pages" {...keys} className="sc-sidebar sc-scroll-quiet relative shrink-0 overflow-y-auto slim:w-14 slim:px-2">
      <div className="sc-sidebar__app shrink-0 slim:justify-center slim:px-0">
        <LogoMark />
        <span className="truncate slim:sr-only">scTerra</span>
      </div>
      {NAV.map(({ label, pages: section }) => (
        <div key={section[0]} className="flex shrink-0 flex-col">
          {/* With only icons, the gap alone parts the groups. The name is still read out, and is pushed out of a box that hides it, or the column would scroll sideways. */}
          {label && <p className="sc-nav-label slim:h-4 slim:overflow-hidden slim:p-0 slim:indent-20 slim:whitespace-nowrap">{label}</p>}
          {section.filter(shown).map((page) => (
            <NavLink key={page} page={page} current={current} part={part} />
          ))}
        </div>
      ))}
      <div className="mt-auto flex shrink-0 flex-col pt-6">
        {NAV_TOOLS.map((page) => (
          <NavLink key={page} page={page} current={current} part={part} />
        ))}
      </div>
    </nav>
  )
}

/**
 * The same pages along the top: twenty names don't fit in a row, so each group is a menu. Its keys are any
 * menu bar's: left and right go along it, taking an open menu with them, and Down opens the one they're on.
 */
function TopNav({ current, part, shown }: NavProps) {
  /** The menu open, and whether the keys brought it, for it to open on its first row. */
  const [open, setOpen] = useState<{ label: string; byKey: boolean } | null>(null)
  const { onKeyDown, ...bar } = useNavKeys<HTMLDivElement>(true)
  const alongMenus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return onKeyDown(event)
    // With Alt they're Back and Forward.
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    const links = navLinks(event.currentTarget)
    const from = links.findIndex((link) => link.dataset.menu === open.label)
    const next = links.at((from + (event.key === 'ArrowRight' ? 1 : -1)) % links.length)!
    // Settings and Design have no menu, so there the open one only closes.
    next.focus()
    setOpen(next.dataset.menu ? { label: next.dataset.menu, byKey: true } : null)
  }
  const menu = (label: string, section: InternalPage[], end = false) => (
    <TopMenu
      key={label}
      label={label}
      pages={section}
      current={current}
      end={end}
      open={open?.label === label}
      byKey={open?.byKey}
      onOpenChange={(next) => setOpen((now) => (next ? { label, byKey: false } : now?.label === label ? null : now))}
    />
  )
  return (
    <nav aria-label="Browser pages" className="shrink-0">
      <div className="sc-topnav" {...bar} onKeyDown={alongMenus}>
        <div className="mr-3 flex items-center gap-2.5 font-semibold max-[720px]:mr-1">
          <LogoMark />
          <span className="max-[720px]:sr-only">scTerra</span>
        </div>
        {NAV.map(({ label, pages: section }) => (label ? menu(label, section.filter(shown)) : section.map((page) => <TopLink key={page} page={page} current={current} />)))}
        <span className="flex-1" />
        {menu('Tools', NAV_TOOLS, true)}
      </div>
      {PARTS[current] && <Parts page={current} part={part} across />}
    </nav>
  )
}

function TopLink({ page, current }: { page: InternalPage; current: InternalPage }) {
  const { title, icon } = pages[page]
  return (
    <a href={`sc://${page}/`} aria-label={title} title={title} aria-current={page === current ? 'page' : undefined} className="sc-nav-item shrink-0">
      <Icon name={icon} />
      <span className="max-[720px]:sr-only">{title}</span>
    </a>
  )
}

function TopMenu({ label, pages: section, current, end, open, byKey, onOpenChange }: { label: string; pages: InternalPage[]; current: InternalPage; end: boolean; open: boolean; byKey?: boolean; onOpenChange: (open: boolean) => void }) {
  // The group with the open page in it says so, as the page's own row does in the sidebar.
  const here = section.includes(current)
  return (
    <Menu
      label={label}
      width="w-60"
      align={end ? 'end' : 'start'}
      open={open}
      onOpenChange={onOpenChange}
      onRow={byKey}
      trigger={(props) => (
        <button type="button" {...props} data-menu={label} aria-current={here ? 'page' : undefined} className="sc-nav-item shrink-0 gap-1.5!">
          {label}
          <ChevronDown aria-hidden size={14} />
        </button>
      )}
    >
      {() => section.map((page) => <MenuItem key={page} href={`sc://${page}/`} icon={<Icon name={pages[page].icon} />} label={pages[page].title} current={page === current} />)}
    </Menu>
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
  const top = useMark('data-page-nav') === 'top' && current !== 'assistant'
  const part = useOpenPart(PARTS[current])
  const [isPrivate, setPrivate] = useState(false)
  const notHere = isPrivate ? NOT_PRIVATE[current] : undefined
  useEffect(() => void api().invoke('browser:is-private').then(setPrivate), [])

  useEffect(() => {
    document.title = title
  }, [title])

  return (
    <TooltipProvider>
      <div className={cx('flex h-full', top && 'flex-col')}>
        {/* The assistant wants the width, and has its own way back to Settings. */}
        {current !== 'assistant' && (top ? <TopNav current={current} part={part} shown={shown} /> : <SideNav current={current} part={part} shown={shown} />)}
        {current === 'assistant' ? (
          <main className="min-w-0 flex-1">
            <Page />
          </main>
        ) : (
          // A steady gutter, so a page doesn't shift sideways when it's long enough to scroll.
          <main className="sc-scroll-quiet relative min-h-0 min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] [scrollbar-width:thin]">
            <div className={cx('mx-auto flex flex-col gap-6 px-8 pt-8 pb-14 max-[720px]:px-5 max-[720px]:pt-6', wide ? 'max-w-300' : 'max-w-240')}>
              {(!bare || notHere) && <PageHeader title={title} summary={summary} actions={<div ref={setActions} className="flex flex-wrap items-center gap-2 empty:hidden" />} />}
              <PageActionsSlot.Provider value={actions}>{notHere ? <EmptyState>{notHere}</EmptyState> : <Page />}</PageActionsSlot.Provider>
            </div>
          </main>
        )}
      </div>
    </TooltipProvider>
  )
}
