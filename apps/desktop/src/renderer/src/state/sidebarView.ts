import { create } from 'zustand'

export type SidebarView = 'tabs' | 'today' | 'bookmarks' | 'reading' | 'history' | 'chats'

/** What the new sidebar shows. Kept here rather than in it, as a sidebar that hides is taken down each time it goes. */
export const useSidebarView = create<{ view: SidebarView; show: (view: SidebarView) => void }>((set) => ({
  view: 'tabs',
  // Its own button again goes back to the tabs.
  show: (view) => set((s) => ({ view: s.view === view ? 'tabs' : view }))
}))
