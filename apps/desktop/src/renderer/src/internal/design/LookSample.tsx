import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, useMark, type IconLook, type IconName } from '@scbrowser/ui'
import { lookSheet } from '@scbrowser/ui/standalone'
import { lookMarks, type AssistantLookId, type BriefLookId, type Look, type NewTabLayoutId, type PageNavId } from '@scbrowser/shared'
import css from './sample.css?raw'

/*
 * Small pictures of a look, drawn with the look itself: the same stylesheets as the app, in a shadow root
 * whose host carries that look's marks. So a sample can't say one thing and the browser do another.
 */
let sheet: CSSStyleSheet | null = null
function sampleSheet(): CSSStyleSheet {
  if (!sheet) {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(`${lookSheet()}\n${css}`)
  }
  return sheet
}

/** What's in it is only looked at: it's hidden from screen readers and takes no clicks. Name it beside it. */
export function LookSample({ look, tall = false, children }: { look: Look; tall?: boolean; children: ReactNode }) {
  const host = useRef<HTMLSpanElement>(null)
  const [root, setRoot] = useState<ShadowRoot | null>(null)
  const theme = useMark('data-theme') ?? 'light'
  useLayoutEffect(() => {
    const made = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })
    made.adoptedStyleSheets = [sampleSheet()]
    setRoot(made)
  }, [])
  const { marks, values } = lookMarks({ ...look, performanceMode: false })
  return (
    <span ref={host} aria-hidden className={`pointer-events-none block overflow-hidden rounded-sm ${tall ? 'h-36' : 'h-24'}`}>
      {root && createPortal(
          <div className="look sc-app sample" {...marks} data-theme={theme} style={values as CSSProperties}>
            {children}
          </div>,
          root
        )}
    </span>
  )
}

const iconsOf = (look: Look): IconLook => look.uiIcons

/** A little browser window in a look, for the ready-made ones. */
export function WindowSample({ look }: { look: Look }) {
  const icons = iconsOf(look)
  return (
    <LookSample look={look} tall>
      <div className="window">
        <div className="tabs">
          {(['history', 'bookmarks', 'briefs'] as const).map((name, index) => (
            <span key={name} className={index === 0 ? 'tab open' : 'tab'}>
              <Icon name={name} size={11} look={icons} />
              <i />
            </span>
          ))}
        </div>
        <div className="page">
          <h1>Browse the World</h1>
          <div className="sc-panel">
            <p>Words on a panel</p>
            <div className="line">
              <span className="sc-btn sc-btn--primary">Open</span>
              <span className="sc-btn">Later</span>
            </div>
          </div>
        </div>
      </div>
    </LookSample>
  )
}

export function FontSample({ look }: { look: Look }) {
  return (
    <LookSample look={look}>
      <div className="middle words">
        <h1>Browse the World</h1>
        <p>Tabs, bookmarks and 0123456789</p>
      </div>
    </LookSample>
  )
}

export function ButtonSample({ look }: { look: Look }) {
  return (
    <LookSample look={look}>
      <div className="middle">
        <div className="line big">
          <span className="sc-btn sc-btn--primary">Open</span>
          <span className="sc-btn">Later</span>
        </div>
      </div>
    </LookSample>
  )
}

export function CornerSample({ look }: { look: Look }) {
  return (
    <LookSample look={look}>
      <div className="middle">
        <div className="sc-panel wide">
          <div className="line big">
            <span className="sc-input">Search</span>
            <span className="sc-btn sc-btn--primary">Go</span>
          </div>
        </div>
      </div>
    </LookSample>
  )
}

const SHOWN_ICONS: IconName[] = ['home', 'bookmarks', 'assistant', 'passwords', 'timer', 'settings']

export function IconSample({ look }: { look: Look }) {
  return (
    <LookSample look={look}>
      <div className="middle">
        <div className="icons">
          {SHOWN_ICONS.map((name) => (
            <Icon key={name} name={name} size={20} look={iconsOf(look)} />
          ))}
        </div>
      </div>
    </LookSample>
  )
}

export function PanelSample({ look }: { look: Look }) {
  return (
    <LookSample look={look}>
      <div className="middle wash">
        <div className="sc-panel wide">
          <p>
            <b>Reading list</b>
          </p>
          <p className="quiet">Three to read</p>
        </div>
      </div>
    </LookSample>
  )
}

/** Blocks in the places things go. */
function Blocks({ look, className, children }: { look: Look; className: string; children: ReactNode }) {
  return (
    <LookSample look={look}>
      <div className={`blocks ${className}`}>{children}</div>
    </LookSample>
  )
}

const NAV: Record<PageNavId, ReactNode> = {
  sidebar: (
    <>
      <div className="side">
        <i className="on" />
        <i />
        <i />
        <i />
      </div>
      <div className="fill" />
    </>
  ),
  icons: (
    <>
      <div className="side thin">
        <i className="on" />
        <i />
        <i />
        <i />
      </div>
      <div className="fill" />
    </>
  ),
  top: (
    <>
      <div className="over">
        <i className="on" />
        <i />
        <i />
        <i />
      </div>
      <div className="fill" />
    </>
  )
}
export const NavSample = ({ look }: { look: Look }) => (
  <Blocks look={look} className={look.pageNav === 'top' ? 'down' : 'across'}>
    {NAV[look.pageNav]}
  </Blocks>
)

export const SpacingSample = ({ look }: { look: Look }) => (
  <Blocks look={look} className={`rows ${look.pageSpacing}`}>
    {Array.from({ length: look.pageSpacing === 'compact' ? 6 : 4 }, (_, index) => (
      <div key={index} className="row" />
    ))}
  </Blocks>
)

const NEW_TABS: Record<NewTabLayoutId, ReactNode> = {
  stack: (
    <>
      <b className="mark" />
      <b className="search" />
      <b className="box" />
      <b className="box" />
    </>
  ),
  dashboard: (
    <>
      <b className="search" />
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <b key={index} className="box" />
      ))}
    </>
  ),
  split: (
    <>
      <div>
        <b className="mark" />
        <b className="search" />
        <b className="dots" />
      </div>
      <div>
        <b className="box" />
        <b className="box" />
      </div>
    </>
  ),
  quiet: (
    <>
      <b className="mark" />
      <b className="search" />
      <b className="dots" />
    </>
  )
}
export const NewTabSample = ({ look }: { look: Look }) => (
  <Blocks look={look} className={`newtab ${look.newTabLayout}`}>
    {NEW_TABS[look.newTabLayout]}
  </Blocks>
)

/** A question and its answer. The marks do the rest, as they do in the assistant (design.css). */
export const AssistantSample = ({ look }: { look: Look }) => {
  const _look: AssistantLookId = look.assistantLook
  return (
    <LookSample look={look}>
      <div className={`chat ${_look}`}>
        <span className="sc-said">Is it far?</span>
        <span className="sc-reply">
          <i />
          <i />
          <i className="short" />
        </span>
      </div>
    </LookSample>
  )
}

const BRIEFS: Record<BriefLookId, ReactNode> = {
  article: (
    <>
      <b className="head" />
      <i />
      <i />
      <i />
      <i className="short" />
    </>
  ),
  newspaper: (
    <>
      <b className="head" />
      <div className="columns">
        <span>
          <i />
          <i />
          <i />
          <i />
        </span>
        <span>
          <i />
          <i />
          <i />
          <i className="short" />
        </span>
      </div>
    </>
  ),
  cards: (
    <>
      <span className="sc-panel">
        <i />
        <i className="short" />
      </span>
      <span className="sc-panel">
        <i />
        <i className="short" />
      </span>
    </>
  ),
  notebook: (
    <>
      <b className="head" />
      <i />
      <i />
      <i className="short" />
    </>
  )
}
export const BriefSample = ({ look }: { look: Look }) => (
  <LookSample look={look}>
    <div className={`brief ${look.briefLook}`}>{BRIEFS[look.briefLook]}</div>
  </LookSample>
)
