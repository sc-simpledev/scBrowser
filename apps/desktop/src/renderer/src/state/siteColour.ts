import { shadeOf, shadeOfIcon, type AskedColour, type SiteShade } from '@scbrowser/shared'
import { applySiteShade } from '../shared/siteShade'
import { useApp } from './app'
import { useTabs } from './tabs'

/** An installed site's window has no tabs: only its slim bar. */
const isAppWindow = new URLSearchParams(location.search).get('window') === 'app'

const ICON_SIDE = 24
/** Sites remembered at once, so going back to one is in its colour from the first moment. */
const REMEMBERED = 200

/** The main colour of an icon main has already fetched. One still at the site's own address isn't asked for again here. */
async function iconShade(icon: string): Promise<SiteShade | null> {
  if (!icon.startsWith('data:')) return null
  const image = new Image()
  image.src = icon
  try {
    await image.decode()
  } catch {
    return null
  }
  const canvas = new OffscreenCanvas(ICON_SIDE, ICON_SIDE).getContext('2d', { willReadFrequently: true })!
  canvas.drawImage(image, 0, 0, ICON_SIDE, ICON_SIDE)
  return shadeOfIcon(canvas.getImageData(0, 0, ICON_SIDE, ICON_SIDE).data)
}

const siteOf = (url: string) => (/^https?:/i.test(url) && URL.canParse(url) ? new URL(url).host : null)

/** Follows the tab in front and colours the toolbar, or the whole window, like its site (sc://design, under Colour). */
export function connectSiteColour(): () => void {
  let asked: AskedColour | null = null
  let sent = ''
  let frame = 0
  let turn = 0
  const icons = new Map<string, Promise<SiteShade | null>>()
  const sites = new Map<string, SiteShade>()
  const remember = <V>(kept: Map<string, V>, key: string, value: V) => {
    kept.delete(key)
    kept.set(key, value)
    if (kept.size > REMEMBERED) kept.delete(kept.keys().next().value!)
  }

  const find = async (): Promise<SiteShade | null> => {
    const { tabs, activeId } = useTabs.getState()
    const tab = tabs.find(({ id }) => id === activeId)
    const site = tab && siteOf(tab.url)
    if (!site) return null
    let shade = shadeOf(asked?.host === site ? asked.colour : null)
    if (!shade && tab.faviconUrl) {
      if (!icons.has(tab.faviconUrl)) remember(icons, tab.faviconUrl, iconShade(tab.faviconUrl))
      shade = await icons.get(tab.faviconUrl)!
    }
    if (shade) remember(sites, site, shade)
    // Each page of a site starts with no colour and no icon, and the window mustn't blink between them.
    else if (tab.isLoading || !tab.faviconUrl) shade = sites.get(site) ?? null
    return shade
  }

  const paint = async () => {
    const now = ++turn
    const { siteColours, tabLayout } = useApp.getState().settings
    const shade = siteColours === 'off' ? null : await find()
    if (now !== turn) return
    applySiteShade(shade, siteColours === 'window' ? 'window' : 'toolbar')
    // Whose colour the window's own buttons sit on: the toolbar is the top row when tabs are down the side.
    document.documentElement.dataset.top = tabLayout === 'vertical' || isAppWindow ? 'toolbar' : 'tabs'
    const popups = siteColours === 'window' ? shade : null
    const key = JSON.stringify(popups)
    if (key === sent) return
    sent = key
    void window.scb.invoke('window:site-shade', popups)
  }
  const soon = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => void paint())
  }

  const stops = [
    window.scb.on('ui:site-colour', (colour) => {
      asked = colour
      soon()
    }),
    useTabs.subscribe(soon),
    useApp.subscribe((next, last) => next.settings !== last.settings && soon())
  ]
  void window.scb.invoke('window:site-colour').then((colour) => {
    asked ??= colour
    soon()
  })
  return () => {
    cancelAnimationFrame(frame)
    turn++
    stops.forEach((stop) => stop())
  }
}
