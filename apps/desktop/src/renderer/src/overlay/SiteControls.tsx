import { ArrowLeft, Check, ChevronRight, Copy, Lock, Minus, Plus, QrCode, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, moveKeys, Select, Switch } from '@scbrowser/ui'
import { encodeQr, qrPath, siteBlockWord, SITE_POPUP, siteControlsHeight, type SiteAction, type SiteControlsState, type SiteFont } from '@scbrowser/shared'

const act = (action: SiteAction) => void window.scbOverlay.invoke('overlay:site-action', action)
/** `back` for Escape and its cross, which give the keys to what had them. */
const close = (back: boolean) => void window.scbOverlay.invoke('overlay:site-close', back)

function Line({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4" style={{ height: SITE_POPUP.row }}>
      <div className="min-w-0">
        <div className="truncate">{label}</div>
        {hint && <div className="truncate text-xs text-ink-2">{hint}</div>}
      </div>
      {children}
    </div>
  )
}

/** The page's address as a QR code, drawn here: nothing about it leaves the computer. */
function QrView({ url }: { url: string }) {
  const code = useMemo(() => encodeQr(url), [url])
  const [copied, setCopied] = useState(false)
  const shown = url.replace(/^https?:\/\/(www\.)?/, '')
  return (
    <div className="flex flex-col items-center gap-2.5 px-4 py-3" style={{ height: SITE_POPUP.qr }}>
      {code ? (
        <svg role="img" aria-label={`QR code for ${url}`} viewBox={`0 0 ${code.size + 8} ${code.size + 8}`} shapeRendering="crispEdges" className="size-52 shrink-0 bg-[white]">
          <path d={qrPath(code)} fill="black" />
        </svg>
      ) : (
        <p className="grid size-52 place-items-center text-center text-sm text-ink-2">This address is too long for a QR code.</p>
      )}
      <div className="flex w-full min-w-0 items-center gap-1">
        <span title={url} className="min-w-0 flex-1 truncate text-center text-xs text-ink-2">
          {shown}
        </span>
        {/* A plain button: the popups have no tooltip provider for the UI kit's IconButton. */}
        <button
          type="button"
          aria-label={copied ? 'Copied' : 'Copy link'}
          onClick={() => {
            act('copy-link')
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
          className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover"
        >
          {copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
        </button>
      </div>
    </div>
  )
}

/** Everything about the open site in one place, under the padlock. Changes apply at once. */

/** "3 Feb 2027", for a certificate's dates. */
const day = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
export function SiteControls({ state, x, y }: { state: SiteControlsState; x: number; y: number }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    root.current?.focus()
    const away = () => close(false)
    window.addEventListener('blur', away)
    return () => window.removeEventListener('blur', away)
  }, [])
  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-label={`Controls for ${state.site}`}
      className="sc-popup sc-tooltip absolute flex flex-col overflow-hidden outline-none"
      // Taller than the window with everything open, it stops at the window's edge and its middle scrolls.
      style={{ left: x, top: y, width: SITE_POPUP.width, height: siteControlsHeight(state), maxHeight: `calc(100vh - ${y + 8}px)` }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') return close(true)
        // Down the panel a control at a time, as in the menus. A list to pick from keeps its own arrows.
        moveKeys(e, [...e.currentTarget.querySelectorAll<HTMLElement>('button, select')])
      }}
    >
      <div className="flex shrink-0 items-center gap-3 pr-2.5 pl-4" style={{ height: SITE_POPUP.header }}>
        {state.secure ? <Lock aria-hidden size={18} className="shrink-0 text-ink-nav" /> : <TriangleAlert aria-hidden size={18} className="shrink-0 text-danger" />}
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{state.site}</div>
          <div
            className={state.secure ? 'truncate text-xs text-ink-2' : 'truncate text-xs text-danger'}
            title={state.secure ? (state.certificate ? `Certificate for ${state.certificate.subject}\nIssued by ${state.certificate.issuer}\nValid ${day(state.certificate.validFrom)} to ${day(state.certificate.validTo)}` : undefined) : 'Others on the network can see this page and what you type in it.'}
          >
            {state.secure ? (state.certificate ? `Secure · ${state.certificate.issuer}, until ${day(state.certificate.validTo)}` : 'Secure connection') : 'Not secure'}
          </div>
        </div>
        <button type="button" aria-label={state.qrOpen ? 'Back to the site’s controls' : 'QR code for this page'} title={state.qrOpen ? undefined : 'QR code, to open this page on a phone'} onClick={() => act('qr-toggle')} className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover">
          {state.qrOpen ? <ArrowLeft aria-hidden size={16} /> : <QrCode aria-hidden size={16} />}
        </button>
        <button type="button" aria-label="Close" onClick={() => close(true)} className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-nav transition-colors hover:bg-hover">
          <X aria-hidden size={16} />
        </button>
      </div>
      {state.qrOpen ? (
        <QrView url={state.url} />
      ) : (
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex flex-col py-1">
        <div className="flex items-center justify-between gap-3 px-4" style={{ height: SITE_POPUP.row }}>
          <div className="min-w-0">
            <div className="truncate">Tracking protection</div>
            {state.tracking && state.blocked > 0 ? (
              <button type="button" aria-expanded={state.blockedOpen} onClick={() => act('blocked-toggle')} className="flex items-center gap-0.5 text-xs text-ink-2 underline hover:text-ink">
                {state.blocked} blocked on this page
                <ChevronRight aria-hidden size={14} className={state.blockedOpen ? 'rotate-90' : ''} />
              </button>
            ) : (
              <div className="truncate text-xs text-ink-2">{state.tracking === null ? 'Off everywhere, in Settings' : state.tracking ? 'Nothing blocked on this page' : 'Off for this site'}</div>
            )}
          </div>
          {state.tracking !== null && <Switch label="Tracking protection on this site" checked={state.tracking} onChange={() => act('tracking')} />}
        </div>
        {state.blockedOpen && (
          <ul aria-label="Blocked on this page" className="flex flex-col pb-2">
            {state.blockedHosts.map(({ host, count }) => (
              <li key={host} className="flex items-center justify-between gap-3 px-4 text-xs text-ink-nav" style={{ height: SITE_POPUP.blockedRow }}>
                <span className="min-w-0 truncate">{host}</span>
                <span className="shrink-0 text-ink-2 tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        )}
        <Line label="AI on this site" hint={state.ai ? 'Pages can be sent when you ask' : 'Never sent to AI'}>
          <Switch label="Allow AI on this site" checked={state.ai} onChange={() => act('ai')} />
        </Line>
        {/* "When", so it doesn't read as a second Forget this site beside the one in the footer, which clears now. */}
        <Line label="Clear its data" hint={state.forgetOnTabsClose ? 'Signs you out when its last tab closes' : state.forgetOnClose ? 'Signs you out each time scTerra closes' : 'Stays signed in'}>
          <Select aria-label="When to clear this site’s data" className="h-9 w-40" value={state.forgetOnTabsClose ? 'tabs' : state.forgetOnClose ? 'quit' : 'keep'} onChange={(e) => act(`forget:${e.target.value as 'keep' | 'quit' | 'tabs'}`)}>
            <option value="keep">Never</option>
            <option value="quit">When scTerra closes</option>
            <option value="tabs">When its tabs close</option>
          </Select>
        </Line>
        <Line label="Zoom">
          <div className="flex items-center gap-0.5">
            <button type="button" aria-label="Zoom out" onClick={() => act('zoom-out')} className="sc-tool sc-tool--filled grid size-9 place-items-center rounded-button bg-soft text-on-accent-soft hover:bg-soft-hover">
              <Minus aria-hidden size={16} />
            </button>
            <button type="button" aria-label="Reset zoom" title="Reset zoom" onClick={() => act('zoom-reset')} className="h-9 w-14 rounded-md text-sm tabular-nums hover:bg-hover">
              {state.zoom}%
            </button>
            <button type="button" aria-label="Zoom in" onClick={() => act('zoom-in')} className="sc-tool sc-tool--filled grid size-9 place-items-center rounded-button bg-soft text-on-accent-soft hover:bg-soft-hover">
              <Plus aria-hidden size={16} />
            </button>
          </div>
        </Line>
        <Line label="Font">
          <Select aria-label="Font on this site" className="h-9 w-36" value={state.font} onChange={(e) => act(`font:${e.target.value as SiteFont}`)}>
            <option value="default">Site’s own</option>
            <option value="sans">Sans</option>
            <option value="serif">Serif</option>
            <option value="mono">Mono</option>
          </Select>
        </Line>
        {state.workspaces.length > 1 && (
          <Line label="Opens in" hint={state.workspace ? 'Links and addresses for it go there' : 'Whichever workspace you’re in'}>
            <Select aria-label="Workspace this site always opens in" className="h-9 w-32" value={state.workspace ?? ''} onChange={(e) => act(`workspace:${e.target.value}`)}>
              <option value="">Any</option>
              {state.workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </Select>
          </Line>
        )}
      </div>
      <div className="flex flex-col">
        <button
          type="button"
          aria-expanded={state.contentOpen}
          onClick={() => act('content-toggle')}
          className="flex items-center justify-between gap-3 px-4 text-left hover:bg-soft"
          style={{ height: SITE_POPUP.permissionRow }}
        >
          <span className="min-w-0 truncate">
            Site settings
            {/* Held autoplay is a preference that breaks nothing, so it isn't called out as a block. */}
            {!state.contentOpen && state.content.some((row) => row.blocked && !row.locked && row.id !== 'autoplay' && row.id !== 'dark') && (
              <span className="text-ink-2"> · {state.content.filter((row) => row.blocked && !row.locked && row.id !== 'autoplay' && row.id !== 'dark').map((row) => siteBlockWord(row.label)).join(', ')} blocked</span>
            )}
          </span>
          <ChevronRight aria-hidden size={16} className={state.contentOpen ? 'shrink-0 rotate-90 text-ink-2' : 'shrink-0 text-ink-2'} />
        </button>
        {state.contentOpen && (
          <div className="flex flex-col pb-1">
            {state.content.map((row) => (
              // Two lines each (what it is, and how it stands), so a little taller than a permission's one.
              <div key={row.id} className="flex items-center justify-between gap-3 px-4" style={{ height: SITE_POPUP.contentRow }}>
                <div className="min-w-0">
                  <div className="truncate text-sm">{row.label}</div>
                  <div className={row.blocked && !row.locked && row.id !== 'autoplay' && row.id !== 'dark' ? 'truncate text-xs leading-tight text-danger' : 'truncate text-xs leading-tight text-ink-2'}>{row.hint}</div>
                </div>
                {!row.locked && <Switch label={`${row.label} on ${state.site}`} checked={!row.blocked} onChange={() => act(`content:${row.id}`)} />}
              </div>
            ))}
          </div>
        )}
      </div>
      {state.permissions.length > 0 && (
        <div className="flex flex-col">
          <div className="flex h-8.5 items-end px-4 pb-1 text-xs text-ink-2">Permissions</div>
          {state.permissions.map((permission) => (
            <div key={permission.permission} className="flex items-center justify-between gap-3 px-4" style={{ height: SITE_POPUP.permissionRow }}>
              <span className="min-w-0 truncate">
                {permission.label}
                <span className="text-ink-2">{permission.allowed ? ' · allowed' : ' · blocked'}</span>
              </span>
              <button type="button" onClick={() => act(`permission:${permission.permission}`)} className="h-8 shrink-0 rounded-sm px-2.5 text-sm font-semibold text-accent-ink hover:bg-hover">
                Reset
              </button>
            </div>
          ))}
        </div>
      )}
      </div>
      )}
      <div className="mt-auto flex shrink-0 items-center justify-between gap-2 bg-panel px-2" style={{ height: SITE_POPUP.footer }}>
        <Button size="sm" variant="ghost" title={state.cookies ? `${state.site} keeps ${state.cookies} ${state.cookies === 1 ? 'cookie' : 'cookies'}, besides its storage and cache` : undefined} onClick={() => act('forget-now')}>
          Forget this site…
          {typeof state.cookies === 'number' && state.cookies > 0 && <span className="text-xs font-regular text-ink-2 tabular-nums">{state.cookies} {state.cookies === 1 ? 'cookie' : 'cookies'}</span>}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act('settings')}>
          Privacy settings
        </Button>
      </div>
    </div>
  )
}
