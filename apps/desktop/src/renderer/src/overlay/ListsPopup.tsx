import { useEffect, useRef } from 'react'
import { TooltipProvider } from '@scbrowser/ui'
import { LISTS_POPUP, type ListsPopupState } from '@scbrowser/shared'
import { ListPanel } from '../components/lists/ListPanel'
import { useApp } from '../state/app'
import { connectMenuPlace } from '../state/menuPlace'
import { useTabs } from '../state/tabs'

/** The stores the lists read, which belong to the browser UI's page and start empty in this one. */
function connect(): () => void {
  const { invoke, on } = window.scb
  const { setSnapshot } = useTabs.getState()
  void invoke('tabs:snapshot').then(setSnapshot)
  void invoke('settings:get').then((settings) => useApp.setState({ settings, ready: true }))
  void invoke('bookmarks:list').then((bookmarks) => useApp.setState({ bookmarks }))
  void invoke('bookmarks:groups').then((bookmarkGroups) => useApp.setState({ bookmarkGroups }))
  const offs = [
    on('tabs:changed', setSnapshot),
    on('settings:changed', (settings) => useApp.setState({ settings })),
    on('bookmarks:changed', (bookmarks) => useApp.setState({ bookmarks })),
    on('bookmark-groups:changed', (bookmarkGroups) => useApp.setState({ bookmarkGroups }))
  ]
  return () => offs.forEach((off) => off())
}

const close = (back: boolean) => void window.scbOverlay.invoke('overlay:lists-close', back)

/** One of the new sidebar's lists, hanging from its button on the new topbar. */
export default function ListsPopup({ popup, x, y, menuOpen }: { popup: ListsPopupState; x: number; y: number; menuOpen: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(connect, [])
  useEffect(() => connectMenuPlace({ x: popup.x - x, y: popup.y - y }), [popup.x, popup.y, x, y])
  useEffect(() => {
    // So Escape and Tab start here, and a list with something to type in is ready for it.
    const input = box.current?.querySelector('input')
    ;(input ?? box.current)?.focus()
  }, [])
  // Only as tall as its list, as the room round it would take clicks meant for the page.
  useEffect(() => {
    const element = box.current!
    const watch = new ResizeObserver(() => void window.scbOverlay.invoke('overlay:lists-height', element.offsetHeight))
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    const away = () => !menuOpen && close(false)
    window.addEventListener('blur', away)
    return () => window.removeEventListener('blur', away)
  }, [menuOpen])
  return (
    <TooltipProvider>
      <div
        ref={box}
        tabIndex={-1}
        data-testid="lists-popup"
        // The list itself hears it from anything inside it.
        onKeyDown={(e) => e.key === 'Escape' && e.target === e.currentTarget && close(true)}
        className="sc-popup sc-tooltip absolute flex flex-col p-2 pr-3 outline-none" style={{ left: x, top: y, width: LISTS_POPUP.width, minHeight: LISTS_POPUP.minHeight, maxHeight: popup.maxHeight }}
      >
        <ListPanel view={popup.view} onClose={() => close(true)} closeLabel="Close" />
      </div>
    </TooltipProvider>
  )
}
