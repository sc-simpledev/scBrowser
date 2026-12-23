import { AppWindow, BookOpen, CodeXml, FileText, Globe, Sparkles, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { cx, Icon, type IconName } from '@scbrowser/ui'

/** scTerra's own pages wear the icon their sidebar gives them, or a line icon where the set has none. */
const OWN_ICONS: Record<string, IconName | LucideIcon> = {
  // Not a plus, which would look like the New tab button beside it.
  newtab: 'home',
  briefs: 'briefs',
  pdf: FileText,
  settings: 'settings',
  ai: 'ai',
  assistant: 'assistant',
  flags: 'flags',
  history: 'history',
  bookmarks: 'bookmarks',
  downloads: 'downloads',
  tasks: 'processes',
  watching: 'watching',
  reading: 'reading',
  highlights: 'highlights',
  archive: 'archive',
  passwords: 'passwords',
  vpn: 'vpn',
  blocker: 'blocker',
  blocked: 'blocker',
  focus: 'timer',
  stats: 'stats',
  reader: BookOpen,
  error: TriangleAlert,
  welcome: Sparkles,
  code: 'terminal',
  terminal: 'terminal'
}

/** How long an icon that didn't load isn't asked for again, so a sidebar that comes and goes shows the globe at once. */
const RETRY_MS = 5 * 60_000
const failures = new Map<string, number>()
const failedLately = (url: string) => Date.now() - (failures.get(url) ?? -Infinity) < RETRY_MS

function noteFailure(url: string): void {
  // The oldest goes, so a long session keeps only so many.
  if (failures.size >= 500) failures.delete(failures.keys().next().value!)
  failures.set(url, Date.now())
}

interface FaviconProps {
  url: string | null
  /** The tab's address, which picks an icon for scTerra's own pages. */
  pageUrl: string
  isLoading: boolean
  /** Smaller, 14 px, as in a folded group's row of icons. */
  small?: boolean
}

export function Favicon({ url, pageUrl, isLoading, small = false }: FaviconProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(() => (url && failedLately(url) ? url : null))

  if (isLoading) {
    return (
      <span
        aria-hidden
        className="sc-tab-spinner size-4 shrink-0 animate-spin rounded-full border-2 border-track border-t-accent"
      />
    )
  }
  const page = /^sc:\/\/(\w+)/.exec(pageUrl)?.[1]
  // Own keys only: sc://constructor would otherwise draw Object as a component and take the whole bar down.
  const icon = page && Object.hasOwn(OWN_ICONS, page) ? OWN_ICONS[page] : undefined
  if (typeof icon === 'string') return <Icon name={icon} size={small ? 14 : 16} className="shrink-0" />
  // Anything of scTerra's own always has something to show, and source views have no icon of their own.
  const Line = icon ?? (page ? AppWindow : pageUrl.startsWith('view-source:') ? CodeXml : undefined)
  if (Line) return <Line aria-hidden size={small ? 14 : 16} className="shrink-0" />
  if (!url || failedUrl === url) {
    return <Globe aria-hidden size={small ? 14 : 16} className="shrink-0 text-ink-2" />
  }
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      // Drawn with everything round it rather than a frame or two later.
      decoding="sync"
      onError={() => {
        noteFailure(url)
        setFailedUrl(url)
      }}
      className={cx('shrink-0 object-contain', small ? 'size-3.5' : 'size-4')}
    />
  )
}
