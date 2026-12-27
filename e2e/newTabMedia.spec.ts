import { expect, test } from '@playwright/test'
import { DEFAULT_NEW_TAB } from '../packages/shared/src/newtab'
import { activeTab, go, launch, serveSite, setSetting, shortcut, titled, type Harness, type Site } from './app'

let h: Harness
let site: Site

/** Plays a quiet tone in a loop, as a real player would. */
const player = (title: string) =>
  titled(title, `<audio loop autoplay></audio><script>
    const rate = 8000, samples = rate, bytes = new Uint8Array(44 + samples)
    const view = new DataView(bytes.buffer)
    const word = (at, text) => [...text].forEach((c, i) => bytes[at + i] = c.charCodeAt(0))
    word(0, 'RIFF'); view.setUint32(4, 36 + samples, true); word(8, 'WAVEfmt '); view.setUint32(16, 16, true)
    view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true)
    view.setUint16(32, 1, true); view.setUint16(34, 8, true); word(36, 'data'); view.setUint32(40, samples, true)
    for (let i = 0; i < samples; i++) bytes[44 + i] = 128 + Math.round(30 * Math.sin(i / 3))
    document.querySelector('audio').src = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }))
  </script>`)

test.beforeEach(async () => {
  site = await serveSite({ '/one': player('First song'), '/two': player('Second song'), '/three': player('Third song') })
  h = await launch()
  await setSetting(h, { httpsOnly: false, autoplay: 'allow' })
})

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  site.server.close()
})

async function play(path: string, title: string) {
  await go(h, site.url(path))
  await expect(activeTab(h)).toContainText(title)
  await expect.poll(async () => (await h.page(path)).evaluate(() => !document.querySelector('audio')!.paused)).toBe(true)
}

test('a new tab shows what is playing, and pauses, plays and goes to it', async () => {
  const empty = await h.page('sc://newtab')
  await expect(empty.getByRole('combobox', { name: 'Search or enter an address' })).toBeVisible()
  await expect(empty.getByRole('region', { name: 'Now playing' })).toHaveCount(0)

  await play('/one', 'First song')
  const song = await h.page('/one')
  await shortcut(h, 'T')
  const page = await h.page('sc://newtab')
  const media = page.getByRole('region', { name: 'Now playing' })
  await expect(media).toContainText('First song')
  await expect(media).toContainText('Playing')
  // Right under the search box and the question box, and as wide.
  const [ask, box] = [await page.getByRole('region', { name: 'Quick AI' }).boundingBox(), await media.boundingBox()]
  expect(box!.y).toBeGreaterThan(ask!.y)
  expect(box!.y - (ask!.y + ask!.height)).toBeLessThan(24)
  expect(Math.abs(box!.width - ask!.width)).toBeLessThan(2)

  await media.getByRole('button', { name: 'Pause First song' }).click()
  await expect.poll(() => song.evaluate(() => document.querySelector('audio')!.paused)).toBe(true)
  await expect(media).toContainText('Paused')
  await media.getByRole('button', { name: 'Play First song' }).click()
  await expect.poll(() => song.evaluate(() => document.querySelector('audio')!.paused)).toBe(false)

  // The new tab has done its job once the song's tab is back in front.
  await media.getByRole('button', { name: 'Go to First song' }).click()
  await expect(activeTab(h)).toContainText('First song')
  await expect(h.chrome.getByRole('tab')).toHaveCount(1)

  // Turned off in Settings, it's off here too.
  await setSetting(h, { mediaControls: false })
  await shortcut(h, 'T')
  const again = await h.page('sc://newtab')
  await expect(again.getByRole('combobox', { name: 'Search or enter an address' })).toBeVisible()
  await again.waitForTimeout(1300)
  await expect(again.getByRole('region', { name: 'Now playing' })).toHaveCount(0)
})

test('beside what is playing, in split view, a new tab stays where it is', async () => {
  await play('/one', 'First song')
  await shortcut(h, 'T')
  const page = await h.page('sc://newtab')
  const go = page.getByRole('region', { name: 'Now playing' }).getByRole('button', { name: 'Go to First song' })
  await expect(go).toBeVisible()
  const split = () => h.app.evaluate(() => (globalThis as unknown as { scbTabs: { snapshot(): { splitIds: number[]; activeId: number } } }).scbTabs.snapshot())
  await h.app.evaluate(() => {
    const { scbTabs } = globalThis as unknown as { scbTabs: { startSplit(id: number): void; snapshot(): { tabs: { id: number }[] } } }
    scbTabs.startSplit(scbTabs.snapshot().tabs[0]!.id)
  })
  await expect.poll(async () => (await split()).splitIds.length).toBe(2)
  const { activeId } = await split()
  await go.click()
  // The keys go over to it, and both stay on screen.
  await expect.poll(async () => (await split()).activeId).not.toBe(activeId)
  expect((await split()).splitIds).toHaveLength(2)
  await expect(h.chrome.getByRole('tab')).toHaveCount(2)
})

test('three or more fold to one, from however many is chosen', async () => {
  for (const [path, title] of [['/one', 'First song'], ['/two', 'Second song'], ['/three', 'Third song']] as const) {
    await play(path, title)
    await shortcut(h, 'T')
  }
  const page = await h.page('sc://newtab')
  const media = page.getByRole('region', { name: 'Now playing' })
  await expect(media.getByRole('button', { name: '2 more' })).toBeVisible()
  await expect(media.getByRole('listitem')).toHaveCount(1)
  await expect(media).toContainText('Third song')
  // Pausing the one shown keeps it, rather than swapping in another that plays.
  await media.getByRole('button', { name: 'Pause Third song' }).click()
  await expect(media.getByRole('button', { name: 'Play Third song' })).toBeVisible()
  await media.getByRole('button', { name: '2 more' }).click()
  await expect(media.getByRole('listitem')).toHaveText([/First song/, /Second song/, /Third song/])
  await media.getByRole('button', { name: 'Show less' }).click()
  await expect(media.getByRole('listitem')).toHaveCount(1)

  await page.getByRole('button', { name: 'Customise' }).click()
  await page.getByRole('combobox', { name: 'Fold when there are' }).selectOption('4')
  await expect(media.getByRole('listitem')).toHaveCount(3)
  await expect(media.getByRole('button', { name: /more$/ })).toHaveCount(0)
})

test('the logo stands where the clock did, in colours that read', async () => {
  const page = await h.page('sc://newtab')
  const logo = page.getByRole('img', { name: 'scTerra' })
  await expect(logo).toBeVisible()
  await expect(page.getByRole('timer', { name: 'Clock' })).toHaveCount(0)
  for (const [color, on] of [['#101820', 'dark'], ['#f2efe4', 'light']] as const) {
    await setSetting(h, { newTab: { ...DEFAULT_NEW_TAB, background: 'color', color } })
    await page.reload()
    await expect(logo).toHaveAttribute('data-logo-on', on)
  }
  // Neither set reads on a middling colour, so it's on a panel, in the theme's.
  await setSetting(h, { newTab: { ...DEFAULT_NEW_TAB, background: 'color', color: '#d08030' } })
  await page.reload()
  await expect(logo).toBeVisible()
  await expect(logo).not.toHaveAttribute('data-logo-on', /./)
})
