import type { CSSProperties } from 'react'
import { cx } from '@scbrowser/ui'
import { api } from '../api'
import type { OpenSource } from '../../shared/ReplyContent'

/** What the briefs page and its reader share. */

export const openLink = (href: string) => void api().invoke('browser:open', href)
export const openSource: OpenSource = (source, target) => void api().invoke('ai:open-source', { tabId: source.tabId, url: source.url }, target)
export const cleanError = (error: unknown) => (error instanceof Error ? error.message.replace(/^.*Error: /, '') : 'Something went wrong.')

export function dayLabel(time: number): string {
  const day = new Date(time)
  const today = new Date()
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((start(day) - start(today)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === -1) return 'Yesterday'
  if (days === 1) return 'Tomorrow'
  return day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
/** A steady hue for a name, so each brief keeps its colour. */
const hueOf = (name: string) => {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return [200, 155, 38, 285, 0, 240, 95, 330][hash % 8]!
}
const hueStyle = (name: string) => ({ '--hue': hueOf(name) }) as CSSProperties
export const readMinutes = (text: string) => Math.max(1, Math.round(text.split(/\s+/).length / 220))

/** A rounded square with the brief's first letter, in its own colour. */
export function Monogram({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  return (
    <span aria-hidden style={hueStyle(name)} className={cx('sc-hued grid shrink-0 place-items-center rounded-md bg-[var(--hued-soft)] font-semibold text-[var(--hued)]', size === 'md' ? 'size-9 text-md' : 'size-7 text-xs')}>
      {name.trim().charAt(0).toUpperCase() || '·'}
    </span>
  )
}

export const clock = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
export const whenLabel = (time: number) => `${dayLabel(time)} at ${clock(time)}`

/** Reads the address's fragment, which names a brief to show. */
export const fragmentId = () => decodeURIComponent(location.hash.slice(1)) || null

/** Sources worth listing: real pages, not the search engine's own results page. */
export const listedSources = <T extends { url: string }>(sources: T[]) => sources.filter((source) => /^https?:/i.test(source.url) && !/duckduckgo\.com$/.test(new URL(source.url).hostname))
