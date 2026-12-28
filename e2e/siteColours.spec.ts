import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { activeTab, go, launch, newProfile, serveSite, setSetting, titled, type Harness, type Site } from './app'

/** Site colours, a setting since 1.2.4: the toolbar or the whole window in the hue of the website in front. */

let h: Harness
let site: Site
/** A red square with a white border, as a site's icon. */
const RED_ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="white"/><rect x="3" y="3" width="10" height="10" fill="#e00020"/></svg>')}`

test.beforeEach(async () => {
  site = await serveSite({
    '/blue': titled('Blue', '<meta name="theme-color" content="#0b57d0">'),
    '/other-blue': titled('Other blue', '<meta name="theme-color" content="#0b57d0">'),
    '/red': titled('Red', '<meta name="theme-color" content="#d00000">'),
    '/plain': titled('Plain'),
    '/icon': `<!doctype html><head><title>Icon</title><link rel="icon" href="${RED_ICON}"></head>`,
    '/grey': `<!doctype html><head><title>Grey</title><meta name="theme-color" content="#222222"><link rel="icon" href="${RED_ICON.replaceAll('e00020', '333333')}"></head>`
  })
})
test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.closeAllConnections()
  site.server.close()
})

const open = async (path: string, title: string) => {
  await go(h, site.url(path))
  await expect(activeTab(h)).toContainText(title)
}
const root = () => h.chrome.locator('html')
/** The hue, in degrees, that something in the browser's own page is drawn in. */
const hue = (selector: string) =>
  h.chrome.evaluate((selector) => {
    const [element, before] = selector.split('::')
    const { backgroundColor } = getComputedStyle(document.querySelector(element!)!, before && `::${before}`)
    return Number(/oklch\([\d.]+ [\d.]+ ([\d.]+)/.exec(backgroundColor)?.[1] ?? Number.NaN)
  }, selector)
const near = (wanted: number) => ({ asymmetricMatch: (got: unknown) => typeof got === 'number' && Math.abs(((got - wanted + 540) % 360) - 180) < 8 })

test('off until chosen, then the toolbar alone, then the whole window with its popups, by what each site asks for', async () => {
  h = await launch()
  await setSetting(h, { httpsOnly: false })
  await open('/blue', 'Blue')
  await expect(root()).not.toHaveAttribute('data-site-colour')

  await setSetting(h, { siteColours: 'toolbar' })
  await expect(root()).toHaveAttribute('data-site-colour', 'toolbar')
  await expect.poll(() => hue('.sc-site-tint::before')).toEqual(near(259))
  expect(await hue('body')).toBeNaN()

  await setSetting(h, { siteColours: 'window' })
  await expect(root()).toHaveAttribute('data-site-colour', 'window')
  await expect.poll(() => hue('body')).toEqual(near(259))
  const overlay = await h.overlay()
  await expect(overlay.locator('html')).toHaveAttribute('data-site-colour', 'window')
  // The assistant's panel is in it too.
  await h.chrome.getByRole('button', { name: 'Assistant', exact: true }).click()
  await expect.poll(() => hue('aside[aria-label="Assistant"]')).toEqual(near(259))

  // A site that asks for no colour lends its icon's, and one in black and grey leaves scTerra's own.
  await open('/icon', 'Icon')
  await expect.poll(() => hue('body')).toEqual(near(25))
  await open('/grey', 'Grey')
  await expect(root()).not.toHaveAttribute('data-site-colour')
  await expect(overlay.locator('html')).not.toHaveAttribute('data-site-colour')

  // Each tab has its own, and scTerra's pages have none.
  await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url('/blue'))
  await expect.poll(() => hue('body')).toEqual(near(259))
  await h.chrome.getByRole('tab', { name: /Grey/ }).click()
  await expect(root()).not.toHaveAttribute('data-site-colour')
  await go(h, 'sc://history')
  await expect(root()).not.toHaveAttribute('data-site-colour')
})

test('one site’s colour never becomes the next one’s', async () => {
  h = await launch()
  await setSetting(h, { httpsOnly: false, siteColours: 'window' })
  await open('/blue', 'Blue')
  await expect.poll(() => hue('body')).toEqual(near(259))
  // Another host, with no colour and no icon of its own, in the same tab and then in one beside it.
  const plain = site.url('/plain').replace('127.0.0.1', 'localhost')
  await go(h, plain)
  await expect(activeTab(h)).toContainText('Plain')
  await expect(root()).not.toHaveAttribute('data-site-colour')
  await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url('/blue'))
  await expect.poll(() => hue('body')).toEqual(near(259))
  for (let turn = 0; turn < 3; turn++) {
    await h.chrome.getByRole('tab', { name: /Plain/ }).click()
    await expect(root()).not.toHaveAttribute('data-site-colour')
    await h.chrome.getByRole('tab', { name: /Blue/ }).click()
    await expect.poll(() => hue('body')).toEqual(near(259))
  }
})

test('two sites that ask for the same colour both have it, as does each side of split view', async () => {
  h = await launch()
  await setSetting(h, { httpsOnly: false, siteColours: 'window' })
  await open('/blue', 'Blue')
  await expect.poll(() => hue('body')).toEqual(near(259))
  // In the same tab Chromium says nothing, as the colour hasn't changed.
  await go(h, site.url('/other-blue').replace('127.0.0.1', 'localhost'))
  await expect(activeTab(h)).toContainText('Other blue')
  await h.chrome.waitForTimeout(500)
  await expect(root()).toHaveAttribute('data-site-colour', 'window')
  await expect.poll(() => hue('body')).toEqual(near(259))

  await h.chrome.evaluate((url) => window.scb.invoke('tabs:create', url), site.url('/red'))
  await expect.poll(() => hue('body')).toEqual(near(27))
  const [blue, red] = await h.app.evaluate(() => {
    const { scbTabs } = globalThis as unknown as { scbTabs: { startSplit(id: number): void; snapshot(): { tabs: { id: number }[] } } }
    const ids = scbTabs.snapshot().tabs.map(({ id }) => id)
    scbTabs.startSplit(ids[0]!)
    return ids
  })
  // The side being used gives the colour.
  for (const [id, wanted] of [[blue, 259], [red, 27], [blue, 259]] as const) {
    await h.app.evaluate((_, id) => (globalThis as unknown as { scbTabs: { contentsFor(id: number): Electron.WebContents } }).scbTabs.contentsFor(id!).focus(), id)
    await expect.poll(() => hue('body')).toEqual(near(wanted))
  }
})

test('words stay readable whatever the colour, light and dark', async () => {
  h = await launch()
  const worst = await h.chrome.evaluate(() => {
    const root = document.documentElement
    const canvas = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
    const probe = document.body.appendChild(document.createElement('i'))
    const light = (name: string) => {
      probe.style.color = `var(${name})`
      canvas.fillStyle = getComputedStyle(probe).color
      canvas.fillRect(0, 0, 1, 1)
      const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    root.dataset.siteColour = 'window'
    let worst = { ratio: 99, where: '' }
    for (const theme of ['light', 'dark'])
      for (const chroma of [0.06, 0.13])
        for (let hue = 0; hue < 360; hue += 15) {
          root.dataset.theme = theme
          root.style.setProperty('--sc-site-hue', String(hue))
          root.style.setProperty('--sc-site-chroma', String(chroma))
          for (const under of ['--sc-frame', '--sc-site-frame', '--sc-page', '--sc-panel', '--sc-tile'])
            for (const words of ['--sc-ink', '--sc-ink-2', '--sc-ink-nav', '--sc-accent-ink']) {
              const [low, high] = [light(words), light(under)].sort((a, b) => a - b)
              const ratio = (high! + 0.05) / (low! + 0.05)
              if (ratio < worst.ratio) worst = { ratio, where: `${words} on ${under}, ${theme}, hue ${hue}, ${chroma}` }
            }
        }
    return worst
  })
  expect(worst.ratio, worst.where).toBeGreaterThanOrEqual(4.5)
})

test('whoever had the old flag on keeps the toolbar’s colour, and the flag is gone', async () => {
  const profile = newProfile()
  writeFileSync(join(profile, 'flags.json'), JSON.stringify(['wobbly-tabs', 'site-colours']))
  h = await launch(profile)
  await setSetting(h, { httpsOnly: false })
  await open('/blue', 'Blue')
  await expect(root()).toHaveAttribute('data-site-colour', 'toolbar')
  await expect(root()).toHaveAttribute('data-flag-wobbly-tabs', '')
  // Where the setting was when it had just been moved, which still leads to where it is.
  await go(h, 'sc://settings/#appearance')
  const settings = await h.page('sc://design')
  await settings.getByRole('link', { name: 'Colour', exact: true }).click()
  await expect(settings.getByRole('combobox', { name: 'Site colours' })).toHaveValue('toolbar')
  await settings.getByRole('combobox', { name: 'Site colours' }).selectOption('off')
  await h.close()
  // Turned off, it stays off.
  h = await launch(profile)
  await setSetting(h, { httpsOnly: false })
  await open('/blue', 'Blue')
  await expect(root()).not.toHaveAttribute('data-site-colour')
})
