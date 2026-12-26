import { Pin, PinOff } from 'lucide-react'
import { cx } from '@scbrowser/ui'
import { useTabDrag } from '../state/tabDrag'
import { useTabs } from '../state/tabs'
import { useTabDrop } from '../state/useTabDrop'

/**
 * Where to let go of a tab to pin it, or to unpin a pinned one: only there while one is dragged, and
 * clear of the tabs so one moved to the end isn't pinned by accident.
 */
export function PinDrop({ className }: { className?: string }) {
  const dragged = useTabDrag((s) => s.id)
  const tab = useTabs((s) => s.tabs.find((one) => one.id === dragged))
  const { over, drops } = useTabDrop(({ id, pinned }) => void window.scb.invoke('tabs:pin', id, !pinned))
  if (!tab) return null
  const Mark = tab.pinned ? PinOff : Pin
  return (
    <div
      data-testid="pin-drop"
      {...drops}
      className={cx('flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-on-accent-soft transition-colors', over ? 'bg-track' : 'bg-accent-soft', className)}
    >
      <span className="grid size-5 shrink-0 place-items-center">
        <Mark aria-hidden size={16} />
      </span>
      <span className="truncate">{tab.pinned ? 'Drop here to unpin' : 'Drop here to pin'}</span>
    </div>
  )
}
