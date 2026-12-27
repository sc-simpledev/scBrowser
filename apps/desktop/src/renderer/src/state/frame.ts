/**
 * Tells the main process the frame's colours as drawn, for the strip behind the window buttons, which
 * the system fills. The accent, its tint, the theme and the hue flags all change them.
 */
export function connectFrame(): () => void {
  const root = document.documentElement
  const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
  // Drawn and read back, since the colours are written as oklch() and the system wants #rrggbb.
  const hex = (colour: string) => {
    canvas.fillStyle = colour
    canvas.fillRect(0, 0, 1, 1)
    return `#${[...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((part) => part.toString(16).padStart(2, '0')).join('')}`
  }
  const probe = document.createElement('i')
  probe.style.cssText = 'position:absolute;visibility:hidden;background:var(--sc-top,var(--sc-frame));color:var(--sc-ink)'
  document.body.append(probe)
  let sent = ''
  let frame = 0
  const report = () => {
    const { backgroundColor, color } = getComputedStyle(probe)
    const colours = [hex(backgroundColor), hex(color), root.dataset.theme === 'dark'] as const
    if (String(colours) === sent) return
    sent = String(colours)
    void window.scb.invoke('window:frame', ...colours)
  }
  const watcher = new MutationObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(report)
  })
  watcher.observe(root, { attributes: true })
  report()
  return () => {
    cancelAnimationFrame(frame)
    watcher.disconnect()
    probe.remove()
  }
}
