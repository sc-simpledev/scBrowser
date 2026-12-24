import type { SavedTurn } from '@scbrowser/shared'

/** A chat as it was last saved or read by one of the places showing it. A saved copy that differs came from another: the side panel, or a tab. */
export interface KnownChat {
  id: string
  turns: string
}

export const knownChat = (id: string, turns: SavedTurn[]): KnownChat => ({ id, turns: JSON.stringify(turns) })

/** The saved chat, where this copy of it was the same. What only this copy has (photos, why a reply ended) stays with it. */
export function caughtUp<T extends SavedTurn>(mine: T[], saved: SavedTurn[]): T[] {
  return saved.map((turn, index) => (mine[index]?.role === turn.role && mine[index].content === turn.content ? { ...mine[index], ...turn } : turn) as T)
}
