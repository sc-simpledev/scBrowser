import type { WebContents } from 'electron'
import type { AskedColour } from '@scbrowser/shared'

const WORLD = 1027

/** What the page's `theme-color` comes to, as `#rrggbb`: the first that holds just now, read as the page would draw it. */
const READ = `(() => {
  const asked = [...document.querySelectorAll('meta[name="theme-color" i]')].find((meta) => !meta.media || matchMedia(meta.media).matches)
  if (!asked) return null
  const drawn = new OffscreenCanvas(1, 1).getContext('2d')
  drawn.fillStyle = asked.content
  return drawn.fillStyle
})()`

/**
 * Reads the colour from the page itself. Chromium only tells of a change, so a site asking for the very
 * colour the last one in its tab asked for (two addresses of one company, say) says nothing.
 */
export async function askedColour(contents: WebContents): Promise<AskedColour | null> {
  const url = contents.getURL()
  const colour: unknown = await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: READ }]).catch(() => null)
  if (contents.isDestroyed() || contents.getURL() !== url || typeof colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(colour)) return null
  return { host: new URL(url).host, colour }
}
