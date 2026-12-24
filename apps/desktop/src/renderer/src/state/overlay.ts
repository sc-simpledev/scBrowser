import { create } from 'zustand'
import type { TooltipHost } from '@scbrowser/ui'
import { EMPTY_OVERLAY, TOOLTIP_GAP, TOOLTIP_REGION, type OmniboxPopupState, type OverlayState, type TooltipState } from '@scbrowser/shared'

interface OverlayStore extends OverlayState {
  setOmnibox: (omnibox: OmniboxPopupState | null) => void
  setTooltip: (tooltip: TooltipState | null) => void
}

export const useOverlay = create<OverlayStore>((set) => ({
  ...EMPTY_OVERLAY,
  setOmnibox: (omnibox) => set({ omnibox }),
  setTooltip: (tooltip) => set({ tooltip })
}))

export const overlayTooltipHost: TooltipHost = {
  show: (anchor, label, shortcut) => {
    // Buttons along the window's foot have no room below them.
    const below = anchor.y + anchor.height + TOOLTIP_GAP + TOOLTIP_REGION.height <= window.innerHeight
    useOverlay.getState().setTooltip({ anchor, label, shortcut, ...(below ? {} : { placement: 'above' as const }) })
  },
  hide: () => useOverlay.getState().setTooltip(null)
}

/** More of a title or address than any row shows. */
const ROW_CHARS = 500
const clip = (text: string, max = ROW_CHARS) => (text.length > max ? text.slice(0, max) : text)

/**
 * What the popups draw, cut to what they show: main refuses more, and one bookmarklet or playground's
 * address of tens of thousands of characters among the matches left the whole list as it was before.
 * Rows are picked by where they are, so nothing here needs the rest.
 */
function forDrawing({ omnibox, tooltip }: OverlayState): OverlayState {
  return {
    omnibox: omnibox && {
      ...omnibox,
      ...(omnibox.query === undefined ? {} : { query: clip(omnibox.query) }),
      suggestions: omnibox.suggestions.map((row, index) => {
        const { action } = row
        return {
          ...row,
          id: row.id.length > ROW_CHARS ? `${index}:${clip(row.id)}` : row.id,
          title: clip(row.title),
          ...(row.detail === undefined ? {} : { detail: clip(row.detail) }),
          action: 'url' in action ? { ...action, url: clip(action.url) } : 'text' in action ? { ...action, text: clip(action.text) } : action
        }
      })
    },
    tooltip: tooltip && { ...tooltip, label: clip(tooltip.label), ...(tooltip.detail === undefined ? {} : { detail: clip(tooltip.detail, 200) }) }
  }
}

/** Mirrors overlay state to the main process, at most once per frame. */
export function connectOverlay(): () => void {
  let frame = 0
  const unsubscribe = useOverlay.subscribe(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const { omnibox, tooltip } = useOverlay.getState()
      void window.scb.invoke('overlay:set', forDrawing({ omnibox, tooltip }))
    })
  })
  // Popups anchored to the window shouldn't outlive it losing focus.
  const onBlur = () => useOverlay.getState().setTooltip(null)
  window.addEventListener('blur', onBlur)
  // The main process saw the pointer reach a page, which this view can't see for itself.
  const offClear = window.scb.on('overlay:clear-tooltip', onBlur)
  return () => {
    cancelAnimationFrame(frame)
    unsubscribe()
    offClear()
    window.removeEventListener('blur', onBlur)
  }
}
