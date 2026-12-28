import { useRef, useState } from 'react'
import { cx } from '@scbrowser/ui'
import type { BookmarkGroup } from '@scbrowser/shared'
import { isComposing } from '../shared/composing'
import { useBookmarkDrag } from './useBookmarkDrops'

/** A bookmark folder's name, changed where it's shown: after Rename folder, or as it's made by dropping one bookmark on another. */
export function FolderName({ group, className }: { group: BookmarkGroup; className?: string }) {
  const [draft, setDraft] = useState(group.name)
  // Enter or Escape takes the box away, and its blur can follow: only the first of them counts.
  const finished = useRef(false)
  const finish = (save: boolean) => {
    if (finished.current) return
    finished.current = true
    useBookmarkDrag.setState({ naming: null })
    if (save && draft.trim() && draft.trim() !== group.name) void window.scb.invoke('bookmarks:rename-group', group.id, draft.trim())
  }
  return (
    <input
      autoFocus
      aria-label="Folder name"
      value={draft}
      maxLength={80}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (isComposing(e) || (e.key !== 'Enter' && e.key !== 'Escape')) return
        const row = e.currentTarget.parentElement
        const at = [...(row?.children ?? [])].indexOf(e.currentTarget)
        finish(e.key === 'Enter')
        // The folder takes the box's place, and its keys, which would otherwise be left with nothing.
        requestAnimationFrame(() => (row?.children[at] as HTMLElement | undefined)?.focus())
      }}
      className={cx('sc-no-drag shrink-0 rounded-sm border border-outline bg-page px-2 text-ink', className)}
    />
  )
}
