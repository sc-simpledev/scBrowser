import type { BaseWindow, WebContents, WebContentsView } from 'electron'

/**
 * Takes a page out of its window for good, for calling just before closing the page: hidden at once,
 * and out once the page has gone. A page that has the keyboard asks about its window as it's
 * destroyed, and one still loading its first address then crashed the whole browser if it had been
 * taken out already (Electron 45, on slower computers, about once in a hundred tries).
 */
export function takeOut(window: BaseWindow, view: WebContentsView): void {
  const out = () => {
    if (!window.isDestroyed()) window.contentView.removeChildView(view)
  }
  // A page that was a popup's own window can lose its contents before the view does, as the window closes.
  const contents = view.webContents as WebContents | undefined
  if (!contents || contents.isDestroyed()) return out()
  view.setVisible(false)
  contents.once('destroyed', () => setImmediate(out))
}
