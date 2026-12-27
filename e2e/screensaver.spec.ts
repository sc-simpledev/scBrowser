import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { DEFAULT_NEW_TAB } from '../packages/shared/src/newtab'
import { activeTab, go, launch, newProfile, serveSite, setSetting, shortcut, titled, type Harness } from './app'

/** The screensaver (sc://flags): a new tab, Ctrl K, Screensaver. */

let h: Harness

async function start(flags = ['screensaver']) {
  const profile = newProfile()
  writeFileSync(join(profile, 'flags.json'), JSON.stringify(flags))
  h = await launch(profile)
}

test.afterEach(() => h.close().catch(() => undefined))

async function palette() {
  await shortcut(h, 'k')
  const overlay = await h.overlay()
  const box = overlay.getByRole('combobox')
  await expect(box).toBeVisible()
  await box.fill('screensaver')
  return { overlay, row: overlay.getByRole('option', { name: 'Screensaver', exact: true }) }
}

const full = () => h.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.isFullScreen())
/** Whether the page in front covers the whole window. */
const covers = () =>
  h.app.evaluate(({ BaseWindow }) => {
    const { scbTabs } = globalThis as unknown as { scbTabs: { snapshot(): { activeId: number }; contentsFor(id: number): Electron.WebContents; shownBounds(contents: Electron.WebContents): Electron.Rectangle } }
    const { x, y, width } = scbTabs.shownBounds(scbTabs.contentsFor(scbTabs.snapshot().activeId))
    return x === 0 && y === 0 && width >= BaseWindow.getAllWindows()[0]!.getContentBounds().width
  })

async function saver() {
  const { row } = await palette()
  await row.click()
  const page = await h.page('sc://newtab')
  await expect(page.getByTestId('screensaver')).toBeVisible()
  return page
}

test('fills the screen with only the new tab’s background and the time, until a key is pressed', async () => {
  await start()
  const page = await saver()
  await expect.poll(full).toBe(true)
  await expect.poll(covers).toBe(true)
  await expect(page.getByRole('timer', { name: 'Clock' })).toBeVisible()
  // Nothing else of the new tab is there.
  await expect(page.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('main')).toHaveCount(0)
  await expect(page.locator('.sc-newtab-wash')).toHaveCount(1)
  await page.waitForTimeout(500)
  await page.keyboard.press('a')
  await expect(page.getByTestId('screensaver')).toHaveCount(0)
  await expect.poll(full).toBe(false)
  await expect.poll(covers).toBe(false)
  await expect(page.getByRole('button', { name: 'Customise' })).toBeVisible()
})

test('shows the time only if it’s wanted, which Customise says', async () => {
  await start()
  const page = await h.page('sc://newtab')
  await page.getByRole('button', { name: 'Customise' }).click()
  const time = page.getByRole('switch', { name: 'Time in the screensaver' })
  // It's on until chosen otherwise, whether or not the new tab has a clock.
  await expect(time).toHaveAttribute('aria-checked', 'true')
  await time.click()
  await expect(time).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('complementary', { name: 'Customise new tab' }).getByRole('button', { name: 'Close' }).click()
  await saver()
  await expect(page.getByRole('timer', { name: 'Clock' })).toHaveCount(0)
  // A click ends it too.
  await page.waitForTimeout(500)
  await page.mouse.click(300, 300)
  await expect(page.getByTestId('screensaver')).toHaveCount(0)
})

test('is only offered on a new tab, with its flag on', async () => {
  await start()
  const site = await serveSite({ '/plainpage': titled('Plain page') })
  await go(h, site.url('/plainpage'))
  await expect(activeTab(h)).toContainText('Plain page')
  const { overlay, row } = await palette()
  await expect(overlay.getByRole('listbox').or(overlay.getByText('Nothing matches')).first()).toBeVisible()
  await expect(row).toHaveCount(0)
  site.server.close()
  await h.close()

  await start([])
  await expect((await palette()).row).toHaveCount(0)
  const page = await h.page('sc://newtab')
  await page.getByRole('button', { name: 'Customise' }).click()
  await expect(page.getByRole('switch', { name: 'Show seconds' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Time in the screensaver' })).toHaveCount(0)
})

test('going to another tab ends it, and a window that was full screen stays so', async () => {
  await start()
  await setSetting(h, { tabLayout: 'vertical' })
  await h.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.setFullScreen(true))
  await expect.poll(full).toBe(true)
  const page = await saver()
  await h.app.evaluate(() => void (globalThis as unknown as { scbTabs: { create(url: string): number } }).scbTabs.create('sc://settings'))
  await expect(activeTab(h)).toContainText('Settings')
  await expect(page.getByTestId('screensaver')).toHaveCount(0)
  expect(await full()).toBe(true)
})

test('the time is in the middle, with its seconds and in a long format too', async () => {
  await start()
  await setSetting(h, { newTab: { ...DEFAULT_NEW_TAB, clockSeconds: true } })
  const page = await h.page('sc://newtab')
  await page.reload()
  await saver()
  await page.addStyleTag({ content: '[data-testid=screensaver] * { transition: none !important }' })
  /** How far the middle of the words is from the middle of the window, and whether they fit. */
  const middle = () =>
    page.evaluate(() => {
      const range = document.createRange()
      range.selectNodeContents(document.querySelector('.sc-screensaver-clock')!)
      const { left, right } = range.getBoundingClientRect()
      return { off: Math.abs((left + right) / 2 - innerWidth / 2), fits: left >= 0 && right <= innerWidth }
    })
  await expect(page.getByRole('timer', { name: 'Clock' })).toContainText(/\d:\d\d:\d\d/)
  expect((await middle()).off).toBeLessThan(12)
  // Every minute has a place of its own; none of them is off to a side.
  await page.clock.install({ time: new Date(2026, 11, 26, 22, 40, 50) })
  for (let minute = 0; minute < 9; minute++) {
    await page.clock.runFor(60_000)
    const { off, fits } = await middle()
    expect(off).toBeLessThan(12)
    expect(fits).toBe(true)
  }
})
