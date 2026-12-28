import { ipcRenderer, type IpcRendererEvent } from 'electron'
import { ALL_MARKS, ALL_VALUES, type LookMarks } from '@scbrowser/shared'

/** Light or dark, and the look set at sc://design, as main sends them. */
export interface PageLook extends LookMarks {
  dark: boolean
}

/*
 * scTerra's own pages (its toolbar, popups and sc:// pages) take light or dark, and the look set at
 * sc://design, from the main process, as marks on the page's root (`data-theme` and design.ts's
 * `lookMarks`). Electron 45 on Linux says it's dark when the theme is set to Dark, but pages still see
 * `prefers-color-scheme: light`, so the media query alone left Dark doing nothing. The tokens follow
 * the attribute, and fall back to the media query without it.
 */
// This build has no DOM types, so the page is reached loosely.
/* eslint-disable @typescript-eslint/no-explicit-any */
export function followTheme(): void {
  const page = globalThis as any
  // The intro and set-up play in full, whatever Performance Mode says of the rest.
  const skip = page.location?.protocol === 'sc:' && page.location.hostname === 'welcome' ? 'data-performance' : null
  let look: PageLook = { dark: false, marks: {}, values: {} }
  const apply = () => {
    const root = page.document?.documentElement
    if (!root) return
    root.dataset.theme = look.dark ? 'dark' : 'light'
    // Only what differs is touched: each change to the root is a repaint, and is watched for (state/frame.ts).
    for (const mark of ALL_MARKS) {
      const value = mark === skip ? undefined : look.marks[mark]
      if (value === undefined) root.removeAttribute(mark)
      else if (root.getAttribute(mark) !== value) root.setAttribute(mark, value)
    }
    for (const name of ALL_VALUES) {
      const value = look.values[name]
      if (value === undefined) root.style.removeProperty(name)
      else if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value)
    }
  }
  try {
    look = (ipcRenderer.sendSync('ui:look') as PageLook | null) ?? look
  } catch {
    // As it comes, then.
  }
  apply()
  // This early, the page's root element usually doesn't exist yet: it's set the moment it does, so a
  // dark page never shows a light first frame. The load event is a fallback.
  const document = page.document
  if (document && !document.documentElement && typeof page.MutationObserver === 'function') {
    const watch = new page.MutationObserver(() => {
      if (!document.documentElement) return
      apply()
      watch.disconnect()
    })
    watch.observe(document, { childList: true })
  }
  document?.addEventListener?.('DOMContentLoaded', apply, { once: true })
  ipcRenderer.on('ui:look', (_event: IpcRendererEvent, value: PageLook) => {
    look = value
    apply()
  })
}
