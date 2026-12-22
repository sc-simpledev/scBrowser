import type { ReactNode } from 'react'
import { Button, Spinner } from '@scbrowser/ui'
import { Columns2, ExternalLink, PanelTopOpen, X } from 'lucide-react'
import { LINK_PREVIEW, type LinkPreviewState } from '@scbrowser/shared'
import { siteLabel } from '../shared/urls'

const act = (action: 'open' | 'background' | 'split' | 'close' | 'summarise') => void window.scbOverlay.invoke('overlay:preview-action', action)

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-9 shrink-0 place-items-center rounded-md text-ink-nav transition-colors hover:bg-hover"
    >
      {children}
    </button>
  )
}

/**
 * The frame around a link preview. Its page is a native view placed over the card's lower part,
 * so this only draws the dimmed page behind, the card's edge and the header above the page.
 */
export function LinkPreviewCard({ preview, origin }: { preview: LinkPreviewState; origin: { x: number; y: number } }) {
  const { backdrop, card } = preview
  return (
    <>
      <div
        aria-hidden
        className="absolute bg-(--sc-scrim)"
        style={{ left: backdrop.x - origin.x, top: backdrop.y - origin.y, width: backdrop.width, height: backdrop.height }}
        onMouseDown={() => act('close')}
      />
      {/* Only the header is filled: below it is the page's own view, and while a menu is open this is
          drawn over that view, which has to show through. */}
      <div
        role="dialog"
        aria-label={`Preview of ${siteLabel(preview.url)}`}
        className="absolute flex flex-col rounded-bar shadow-popup"
        style={{ left: card.x - origin.x, top: card.y - origin.y, width: card.width, height: card.height }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') act('close')
        }}
      >
        <header className="flex shrink-0 items-center gap-1.5 rounded-[inherit] bg-page pr-2 pl-4" style={{ height: LINK_PREVIEW.header }}>
          {preview.loading ? (
            <Spinner label="Loading" className="size-3.5" />
          ) : (
            <PanelTopOpen aria-hidden size={16} className="shrink-0 text-ink-2" />
          )}
          <div className="min-w-0 flex-1 pl-1 leading-tight">
            <div className="truncate text-sm font-semibold">{preview.title || siteLabel(preview.url)}</div>
            <div className="truncate text-xs text-ink-2">{siteLabel(preview.url)}</div>
          </div>
          <Button size="sm" variant="primary" onClick={() => act('open')}>
            <ExternalLink aria-hidden size={16} />
            Open as tab
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={preview.loading}
            title="A short summary in the assistant, without opening it"
            onClick={() => act('summarise')}
          >
            Summarise
          </Button>
          <HeaderButton label="Open in split view" onClick={() => act('split')}>
            <Columns2 size={16} />
          </HeaderButton>
          <HeaderButton label="Close preview (Esc)" onClick={() => act('close')}>
            <X size={16} />
          </HeaderButton>
        </header>
      </div>
    </>
  )
}
