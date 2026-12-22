import { EllipsisVertical, Pause, PictureInPicture2, Play } from 'lucide-react'
import { useEffect, useState, type MouseEvent } from 'react'
import { cx, IconButton } from '@scbrowser/ui'
import { nowPlayingTab, PAUSED_SHOWN_MS, type TabState } from '@scbrowser/shared'
import { useApp } from '../state/app'
import { useTabs } from '../state/tabs'
import { Favicon } from './Favicon'
import { siteLabel } from '../shared/urls'


/** The tab Now playing is about: sound or video in a tab that isn't on screen. */
function useNowPlaying(): TabState | null {
  const on = useApp((s) => s.settings.mediaControls)
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const splitIds = useTabs((s) => s.splitIds)
  const [now, setNow] = useState(Date.now())
  const tab = on ? nowPlayingTab(tabs, splitIds.length > 0 ? splitIds : activeId !== null ? [activeId] : [], now) : null
  // A paused player leaves after a while even if nothing else changes.
  const leavesAt = tab?.media === 'paused' && tab.mediaAt ? tab.mediaAt + PAUSED_SHOWN_MS : null
  useEffect(() => {
    if (leavesAt === null) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, leavesAt - Date.now()) + 50)
    return () => clearTimeout(timer)
  }, [leavesAt])
  return tab
}

const act = (tab: TabState, action: 'toggle' | 'pip' | 'focus') => void window.scb.invoke('media:action', tab.id, action)
const menuAt = (tab: TabState, event: MouseEvent<HTMLElement>) => {
  event.preventDefault()
  const rect = event.currentTarget.getBoundingClientRect()
  void window.scb.invoke('media:menu', tab.id, rect.left, rect.bottom + 2)
}

/**
 * Sound or video in a tab you aren't looking at, like Arc's mini player: play and pause, picture in
 * picture, go back to it, and a menu with speed and mute. Under the side tabs, as a button in the
 * rail, or as a chip in the toolbar when tabs are across the top.
 */
export function NowPlaying({ variant }: { variant: 'sidebar' | 'rail' | 'toolbar' }) {
  const tab = useNowPlaying()
  const compact = useApp((s) => s.compact)
  if (!tab) return null
  const playing = tab.media === 'playing'
  const title = tab.title || siteLabel(tab.url)
  const toggleLabel = `${playing ? 'Pause' : 'Play'} ${title}`
  const PlayPause = playing ? Pause : Play

  if (variant === 'rail')
    return (
      <IconButton label={toggleLabel} className="relative size-9 self-center" onClick={() => act(tab, 'toggle')} onContextMenu={(e) => menuAt(tab, e)}>
        <Favicon url={tab.faviconUrl} pageUrl={tab.url} isLoading={false} />
        <span aria-hidden className="absolute right-0.5 bottom-0.5 grid size-4.5 place-items-center rounded-xs bg-page text-ink">
          <PlayPause size={10} className={cx(!playing && 'translate-x-px')} />
        </span>
      </IconButton>
    )

  if (variant === 'toolbar')
    return (
      <span className="sc-no-drag flex h-8 max-w-60 shrink-0 items-center rounded-md bg-tile text-sm" onContextMenu={(e) => menuAt(tab, e)}>
        <button type="button" aria-label={`Go to ${title}`} title={`Go to ${title}`} onClick={() => act(tab, 'focus')} className="flex h-full min-w-0 items-center gap-2 pr-1 pl-2.5">
          <Favicon url={tab.faviconUrl} pageUrl={tab.url} isLoading={false} />
          {!compact && <span className="min-w-0 truncate">{title}</span>}
        </button>
        <button type="button" aria-label={toggleLabel} title={playing ? 'Pause' : 'Play'} onClick={() => act(tab, 'toggle')} className="mr-1 grid size-6 shrink-0 place-items-center rounded-sm transition-colors hover:bg-hover">
          <PlayPause aria-hidden size={14} className={cx(!playing && 'translate-x-px')} />
        </button>
      </span>
    )

  return (
    <section aria-label="Now playing" className="group/media flex shrink-0 items-center gap-0.5 rounded-md bg-tile py-1.5 pr-1.5 pl-2.5" onContextMenu={(e) => menuAt(tab, e)}>
      <button type="button" aria-label={`Go to ${title}`} title={`Go to ${title}`} onClick={() => act(tab, 'focus')} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm text-left">
        <Favicon url={tab.faviconUrl} pageUrl={tab.url} isLoading={false} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{title}</span>
          <span className="truncate text-xs text-ink-2">
            {playing ? 'Playing' : 'Paused'} · {siteLabel(tab.url)}
            {tab.mediaSpeed ? ` · ${tab.mediaSpeed}×` : ''}
          </span>
        </span>
      </button>
      <IconButton size="sm" label={toggleLabel} onClick={() => act(tab, 'toggle')}>
        <PlayPause size={16} className={cx(!playing && 'translate-x-px')} />
      </IconButton>
      <IconButton size="sm" label="Picture in picture" onClick={() => act(tab, 'pip')}>
        <PictureInPicture2 size={16} />
      </IconButton>
      <IconButton size="sm" label="More: speed, mute" onClick={(e) => menuAt(tab, e)}>
        <EllipsisVertical size={16} />
      </IconButton>
    </section>
  )
}
