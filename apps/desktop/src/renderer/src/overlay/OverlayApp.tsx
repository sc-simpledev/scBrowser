import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, cx, TooltipBubble, useMark } from '@scbrowser/ui'
import {
  EMPTY_OVERLAY,
  OVERLAY_MARGIN,
  PERMISSION_LABELS,
  PERMISSION_POPUP,
  POPUP_GAP,
  shortcutLabel,
  TOAST_POPUP,
  isTooltipCard,
  tooltipBox,
  TAB_PREVIEW,
  type TooltipState,
  type OverlayEvents,
  type PermissionPopupState
} from '@scbrowser/shared'
import { AnswerCard } from './AnswerCard'
import { AppLinkPrompt } from './AppLinkPrompt'
import { AuthPopup } from './AuthPopup'
import { PasswordPrompt } from './PasswordPrompt'
import { PasswordSuggest } from './PasswordSuggest'
import { QrResult } from './QrResult'
import { BookmarkEditor } from './BookmarkEditor'
import { CleanupPopup } from './CleanupPopup'
import { CommandPalette } from './CommandPalette'
import { DownloadsPanel } from './DownloadsPanel'
import { ExtensionsPopup } from './ExtensionsPopup'
import { SuggestionList } from './SuggestionList'
import { applySiteShade } from '../shared/siteShade'
import { TabSearch } from './TabSearch'
import { WorkspaceEditor } from './WorkspaceEditor'
import { SiteControls } from './SiteControls'
import { LinkPreviewCard } from './LinkPreviewCard'
import { useQuestion } from './useQuestion'
import { ContextMenu } from './ContextMenu'

// Only the new topbar has these, so their code waits until one is opened.
const ListsPopup = lazy(() => import('./ListsPopup'))

type Payload = OverlayEvents['overlay:state']

/** As for app links: long enough that a click meant for the page underneath can't land on Allow. */
const PROMPT_ARM_DELAY_MS = 500

export function OverlayApp() {
  const [{ state, origin }, setPayload] = useState<Payload>({ state: { ...EMPTY_OVERLAY, permission: null, palette: null, tabSearch: null, appLink: null, extensionsPopup: null, extensionFrame: null, toast: null, bookmarkEditor: null, auth: null, passwordPrompt: null, passwordSuggest: null, cleanup: null, workspaceEditor: null, linkPreview: null, siteControls: null, downloads: null }, origin: { x: 0, y: 0 } })

  useEffect(() => window.scbOverlay.on('overlay:state', setPayload), [])

  // A tooltip must never get in the way: this view takes the pointer wherever it's drawn.
  useEffect(() => {
    const clear = () => void window.scbOverlay.invoke('overlay:tooltip-clear')
    window.addEventListener('pointermove', clear)
    return () => window.removeEventListener('pointermove', clear)
  }, [])

  const { omnibox, tooltip, permission, palette, tabSearch, appLink, extensionsPopup, extensionFrame, toast, bookmarkEditor, auth, passwordPrompt, passwordSuggest, cleanup, workspaceEditor, linkPreview, siteControls, downloads, lists, qrResult, menu, siteShade = null } = state

  useEffect(() => applySiteShade(siteShade, 'window'), [siteShade])
  // Fetched ahead: a menu is placed by how wide its words are, and the first one in another font was placed by the wrong ones.
  const font = useMark('data-font')
  useEffect(() => void document.fonts.load(`1em ${getComputedStyle(document.body).fontFamily}`), [font])
  return (
    <>
      {omnibox && (omnibox.answer || omnibox.suggestions.length > 0) && (
        <div
          className="absolute"
          style={{
            left: omnibox.anchor.x - origin.x,
            top: omnibox.anchor.y + omnibox.anchor.height + POPUP_GAP - origin.y,
            width: omnibox.anchor.width
          }}
        >
          {omnibox.answer ? (
            <AnswerCard answer={omnibox.answer} />
          ) : (
            <SuggestionList
              suggestions={omnibox.suggestions}
              selectedIndex={omnibox.selectedIndex}
              query={omnibox.query}
              onPick={(index) => void window.scbOverlay.invoke('overlay:pick', index)}
            />
          )}
        </div>
      )}
      {palette && <CommandPalette x={palette.x - origin.x} y={palette.y - origin.y} recent={palette.recent ?? []} skills={palette.skills ?? []} hidden={palette.hidden ?? []} keys={palette.keys ?? {}} />}
      {tabSearch && <TabSearch rows={tabSearch.rows} putAway={tabSearch.putAway} x={tabSearch.x - origin.x} y={tabSearch.y - origin.y} />}
      {toast && (
        <div
          role="status"
          className={cx('absolute flex items-center gap-2 rounded-md bg-ink pl-4 text-page', toast.action ? 'pr-1.5' : 'sc-tooltip pr-4')}
          style={{ left: toast.x - origin.x, top: toast.y - origin.y, width: TOAST_POPUP.width, height: TOAST_POPUP.height }}
        >
          <span className="min-w-0 flex-1 truncate">{toast.text}</span>
          {toast.action && (
            <button type="button" onClick={() => void window.scbOverlay.invoke('overlay:toast-action')} className="h-9 shrink-0 rounded-sm px-3 text-sm font-semibold transition-colors hover:bg-page/15">
              {toast.action}
            </button>
          )}
        </div>
      )}
      {bookmarkEditor && <BookmarkEditor key={bookmarkEditor.id} editor={bookmarkEditor} x={bookmarkEditor.x - origin.x} y={bookmarkEditor.y - origin.y} />}
      {linkPreview && <LinkPreviewCard preview={linkPreview} origin={origin} />}
      {permission && <PermissionPopup key={permission.prompt.requestId} popup={permission} origin={origin} />}
      {passwordSuggest && <PasswordSuggest suggest={passwordSuggest} x={passwordSuggest.x - origin.x} y={passwordSuggest.y - origin.y} />}
      {passwordPrompt && <PasswordPrompt prompt={passwordPrompt} x={passwordPrompt.x - origin.x} y={passwordPrompt.y - origin.y} />}
      {/* A frame round the popup's page and nothing in the middle: a menu open over it is drawn above
          that page, so a fill here would hide it. */}
      {extensionFrame && (
        <div
          aria-hidden
          className="absolute rounded-popup border-6 border-page shadow-popup"
          style={{ left: extensionFrame.x - 6 - origin.x, top: extensionFrame.y - 6 - origin.y, width: extensionFrame.width + 12, height: extensionFrame.height + 12 }}
        />
      )}
      {downloads && <DownloadsPanel popup={downloads} x={downloads.x - origin.x} y={downloads.y - origin.y} />}
      {lists && (
        <Suspense>
          <ListsPopup key={lists.view} popup={lists} menuOpen={!!menu} x={lists.x - origin.x} y={lists.y - origin.y} />
        </Suspense>
      )}
      {extensionsPopup && <ExtensionsPopup popup={extensionsPopup} x={extensionsPopup.x - origin.x} y={extensionsPopup.y - origin.y} />}
      {appLink && <AppLinkPrompt key={appLink.url} prompt={appLink} x={appLink.x - origin.x} y={appLink.y - origin.y} />}
      {qrResult && <QrResult key={JSON.stringify(qrResult.finding)} result={qrResult} x={qrResult.x - origin.x} y={qrResult.y - origin.y} />}
      {auth && <AuthPopup key={auth.requestId} auth={auth} x={auth.x - origin.x} y={auth.y - origin.y} />}
      {cleanup && <CleanupPopup cleanup={cleanup} x={cleanup.x - origin.x} y={cleanup.y - origin.y} />}
      {siteControls && <SiteControls state={siteControls} x={siteControls.x - origin.x} y={siteControls.y - origin.y} />}
      {workspaceEditor && <WorkspaceEditor key={workspaceEditor.id ?? 'new'} editor={workspaceEditor} x={workspaceEditor.x - origin.x} y={workspaceEditor.y - origin.y} />}
      {menu ? null : tooltip && isTooltipCard(tooltip) ? (
        <TooltipCard key={`${tooltip.label}:${tooltip.anchor.x}:${tooltip.anchor.y}`} tooltip={tooltip} origin={origin} />
      ) : tooltip && (
        <PlacedTooltip
          key={`${tooltip.label}:${tooltip.anchor.x}`}
          centerX={tooltip.anchor.x + tooltip.anchor.width / 2 - origin.x}
          top={tooltipBox(tooltip).y - origin.y}
          label={tooltip.label}
          shortcut={tooltip.shortcut}
        />
      )}
      {menu && <ContextMenu key={menu.key} menu={menu} origin={origin} />}
    </>
  )
}

function PermissionPopup({ popup, origin }: { popup: PermissionPopupState; origin: { x: number; y: number } }) {
  const { prompt, x, y } = popup
  const answer = (allow: boolean) => void window.scbOverlay.invoke('overlay:permission', prompt.requestId, allow)
  // The page decides when this appears, over itself: a click it lured there mustn't land on Allow.
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), PROMPT_ARM_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  const question = useQuestion(() => void window.scbOverlay.invoke('overlay:question-leave'))
  const wants = prompt.permissions.map((p) => PERMISSION_LABELS[p]).join(' and ')
  return (
    <div
      {...question}
      role="alertdialog"
      aria-label="Site permission"
      className="sc-popup sc-tooltip absolute flex flex-col justify-between gap-3 p-4 outline-none"
      style={{
        left: x + PERMISSION_POPUP.inset - origin.x,
        top: y + PERMISSION_POPUP.inset - origin.y,
        width: PERMISSION_POPUP.width,
        height: PERMISSION_POPUP.height
      }}
    >
      <p>
        <span className="block truncate font-semibold">{new URL(prompt.origin).host}</span>
        <span className="text-ink-2">wants to {wants}</span>
      </p>
      <div className="flex justify-end gap-2">
        <Button size="sm" onClick={() => answer(false)}>Block</Button>
        <Button size="sm" variant="primary" disabled={!armed} onClick={() => answer(true)}>
          Allow
        </Button>
      </div>
    </div>
  )
}

/** Lets an address wrap after its slashes and other separators, rather than mid-word. */
function breakAtSlashes(address: string) {
  return address.split(/(?<=[/?&=#])/).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}

/**
 * A tooltip with more to say: a side tab's hover card (title, then site and memory) beside it, or
 * a whole address under the address bar. Sized as `tooltipBox` worked out, so the overlay fits it.
 */
function TooltipCard({ tooltip, origin }: { tooltip: TooltipState; origin: { x: number; y: number } }) {
  // The overlay is sized to exactly this box, so it goes where it was worked out to.
  const box = tooltipBox(tooltip)
  return (
    <div
      role="tooltip"
      className="sc-popup sc-tooltip absolute flex flex-col justify-center px-3.5 py-1.5 text-xs leading-5"
      style={{ left: box.x - origin.x, top: box.y - origin.y, width: box.width, height: box.height }}
    >
      {tooltip.image && (
        <img
          alt=""
          src={tooltip.image}
          className="mb-2.5 shrink-0 rounded-sm bg-soft object-cover object-top"
          style={{ width: TAB_PREVIEW.width, height: TAB_PREVIEW.height }}
        />
      )}
      <span className={cx(tooltip.wrap ? '[overflow-wrap:anywhere]' : 'line-clamp-2 font-semibold')}>{tooltip.wrap ? breakAtSlashes(tooltip.label) : tooltip.label}</span>
      {tooltip.detail && <span className="mt-1 truncate text-ink-2">{tooltip.detail}</span>}
    </div>
  )
}

/** Centres the tooltip under its anchor, nudged inwards if it would be cut off. */
function PlacedTooltip({ centerX, top, label, shortcut }: { centerX: number; top: number; label: string; shortcut?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [left, setLeft] = useState<number | null>(null)

  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? 0
    const middle = centerX - width / 2
    const max = window.innerWidth - width - OVERLAY_MARGIN / 2
    // While something that matters more is up elsewhere, this view covers only that (`overlayBounds`): nudged in, a button's name would land on a site's question.
    const outside = middle > window.innerWidth || middle + width < 0
    setLeft(outside ? middle : Math.max(OVERLAY_MARGIN / 2, Math.min(max, middle)))
  }, [centerX, label, shortcut])

  return (
    <div ref={ref} className="absolute" style={{ left: left ?? centerX, top, visibility: left === null ? 'hidden' : 'visible' }}>
      <TooltipBubble label={label} shortcut={shortcut && shortcutLabel(shortcut, window.scbOverlay.platform)} />
    </div>
  )
}
