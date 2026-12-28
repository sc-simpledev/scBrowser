/**
 * A right click's menu opens where the button was pressed, which main sees for itself. One asked for with
 * Shift F10 or the Menu key goes by what has the focus, which only the page knows, so it says where that is
 * before asking for its menu: main would otherwise take the pointer, wherever it had been left. `origin` is
 * where the page sits in the window.
 */
export function connectMenuPlace(origin = { x: 0, y: 0 }): () => void {
  const tell = ({ button, clientX, clientY }: MouseEvent) => {
    if (button !== 2) void window.scb.invoke('window:menu-at', Math.round(origin.x + clientX), Math.round(origin.y + clientY))
  }
  window.addEventListener('contextmenu', tell, true)
  return () => window.removeEventListener('contextmenu', tell, true)
}
