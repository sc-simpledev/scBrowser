/**
 * A panel at the window's right: the assistant, a sidebar site, an extension's. It has the width it was
 * left at while there's room. In a smaller window (a laptop at 125 or 150 % scaling, after a big
 * screen) it gives way instead of pushing whatever's to its right past the window's edge.
 */
export const SIDE_PANEL = 'relative ml-(--sc-panel-gap) flex min-w-[min(240px,18%)] shrink flex-col bg-page'
