import type { ReactNode } from 'react'

/** The start of a row for something that isn't a page (a folder, a file, a set of tabs): `SiteTile`'s shape, with an icon in it. */
export function IconTile({ children }: { children: ReactNode }) {
  return (
    // See-through, so it shows on a lit row in a panel too.
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-sm bg-press text-ink-nav">
      {children}
    </span>
  )
}
