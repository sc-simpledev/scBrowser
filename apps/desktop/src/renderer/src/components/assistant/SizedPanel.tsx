import { ChevronDown } from 'lucide-react'
import { useState, type ReactNode, type RefObject } from 'react'
import { ResizeHandle } from '../../shared/ResizeHandle'
import { SIDE_PANEL } from '../../shared/sidePanel'
import { useApp } from '../../state/app'

const MIN_PANEL = 300
const MAX_PANEL = 720
/** The pages step aside while an edge is dragged over them. */
export const setResizing = (resizing: boolean) => void window.scb.invoke('layout:resizing', resizing)

/** The assistant's place at the window's right, as wide as it was left, whichever assistant is in it. */
export function SizedPanel({ label, panelRef, children }: { label: string; panelRef?: RefObject<HTMLElement | null>; children: ReactNode }) {
  const savedWidth = useApp((s) => s.settings.assistantWidth)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const width = dragWidth ?? savedWidth
  return (
    <aside ref={panelRef} aria-label={label} className={SIDE_PANEL} style={{ width }}>
      <ResizeHandle
        label="Assistant width"
        edge="left"
        width={width}
        min={MIN_PANEL}
        max={MAX_PANEL}
        onWidth={setDragWidth}
        onCommit={(assistantWidth) => void window.scb.invoke('settings:set', { assistantWidth })}
        onDragging={setResizing}
      />
      {children}
    </aside>
  )
}

/** The panel's name, with an arrow: it opens the menu that puts Claude or ChatGPT in its place, or scTerra's own back. */
export function PanelName({ children }: { children: string }) {
  return (
    <h2 className="min-w-0 shrink-0 text-md! leading-normal! tracking-normal!">
      <button
        type="button"
        aria-haspopup="menu"
        aria-label={`${children}: choose the assistant here`}
        title="Choose the assistant here"
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect()
          void window.scb.invoke('assistant-site:menu', left, bottom + 4)
        }}
        className="-ml-2 flex h-9 items-center gap-1 rounded-md px-2 transition-colors hover:bg-hover"
      >
        {children}
        <ChevronDown aria-hidden size={14} className="text-ink-2" />
      </button>
    </h2>
  )
}
