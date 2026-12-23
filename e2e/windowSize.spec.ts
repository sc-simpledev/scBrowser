import { expect, test } from '@playwright/test'
import { go, launch, newProfile, serveSite, setSetting, titled } from './app'

// These two also run on a real Windows machine on CI, where a window can be bigger than its screen.
test('a window whose right end went past the screen comes back when the screens change', async () => {
  const h = await launch(newProfile(), [], { SCB_FIT_SCREEN: '1' })
  const bounds = (change?: 'past' | 'inside') =>
    h.app.evaluate(({ BrowserWindow, screen }, change) => {
      const window = BrowserWindow.getAllWindows()[0]!
      const area = screen.getPrimaryDisplay().workArea
      if (window.isMaximized()) window.unmaximize()
      if (change) window.setBounds({ x: change === 'past' ? area.x + area.width - 200 : area.x + 20, y: area.y + 10, width: 540, height: 380 })
      // What Electron says when the scale is changed or a screen is unplugged.
      if (change) screen.emit('display-metrics-changed', {}, screen.getPrimaryDisplay(), ['scaleFactor'])
      const now = window.getBounds()
      return { right: now.x + now.width - area.x - area.width, width: now.width, room: area.width }
    }, change)
  await bounds()
  expect((await bounds('past')).right).toBeGreaterThan(200)
  await expect.poll(async () => (await bounds()).right).toBeLessThanOrEqual(2)
  // One that's fine stays as it is.
  await bounds('inside')
  await h.chrome.waitForTimeout(700)
  expect(Math.abs((await bounds()).width - 540)).toBeLessThanOrEqual(4)
  await h.close()
})

test('a window opens at the size it was closed at, time after time, on a scaled screen too', async () => {
  const profile = newProfile()
  const widths: number[] = []
  for (let start = 0; start < 4; start++) {
    const h = await launch(profile, ['--force-device-scale-factor=1.25'], { SCB_FIT_SCREEN: '1' })
    widths.push(
      await h.app.evaluate(({ BrowserWindow }, first) => {
        const window = BrowserWindow.getAllWindows()[0]!
        if (window.isMaximized()) window.unmaximize()
        if (first) window.setBounds({ x: 0, y: 0, width: 530, height: 370 })
        return window.getBounds().width
      }, start === 0)
    )
    await h.close()
  }
  // Windows adds a few pixels at 125 %, and they used to be saved: 6 more at every start (measured on a real one).
  // Only Windows shows it, so elsewhere this passes either way. The first is the size as it was set, before any rounding.
  const [, ...opened] = widths
  expect(Math.max(...opened) - Math.min(...opened)).toBeLessThanOrEqual(2)
})

test('panels left wide on a big screen stay inside a small window, buttons and all', async () => {
  const site = await serveSite({ '/': titled('Alpha'), '/side': titled('Side') })
  const h = await launch()
  await go(h, site.url('/'))
  await setSetting(h, { tabLayout: 'vertical', sidebarWidth: 480, assistantWidth: 720, sidebarSiteWidth: 720, sidebarSites: [{ url: site.url('/side'), title: 'Side' }] })
  // A 1366-pixel laptop at 125 %, and one at 150 %.
  for (const width of [1093, 911]) {
    await h.app.evaluate(({ BrowserWindow }, width) => {
      const window = BrowserWindow.getAllWindows()[0]!
      if (window.isMaximized()) window.unmaximize()
      window.setSize(width, 560)
    }, width)
    await expect.poll(() => h.chrome.evaluate(() => innerWidth)).toBeLessThanOrEqual(width + 8)
    if ((await h.chrome.getByRole('complementary', { name: 'Assistant' }).count()) === 0) {
      await h.chrome.getByRole('button', { name: 'Assistant', exact: true }).click()
      await h.chrome.getByRole('navigation', { name: 'Sidebar sites' }).getByRole('button', { name: 'Side', exact: true }).click()
    }
    const side = h.chrome.getByRole('complementary', { name: 'Side in the sidebar' })
    await expect(side.getByRole('button', { name: 'Close' })).toBeVisible()
    const past = () =>
      h.chrome.evaluate(() => [...document.querySelectorAll('button, textarea, input, aside')].filter((one) => one.getBoundingClientRect().width > 0 && one.getBoundingClientRect().right > innerWidth + 1).map((one) => one.getAttribute('aria-label')))
    await expect.poll(past).toEqual([])
    // The page keeps some room of its own, and the panel's page is drawn where the panel is.
    expect((await h.chrome.getByTestId('page-slot').boundingBox())!.width).toBeGreaterThan(100)
    const drawn = () =>
      h.app.evaluate(({ BrowserWindow }) => {
        const all = BrowserWindow.getAllWindows()[0]!.contentView.children as Electron.WebContentsView[]
        const bounds = all.find((view) => view.webContents?.getURL().endsWith('/side'))!.getBounds()
        return [bounds.x, bounds.x + bounds.width]
      })
    const box = (await side.boundingBox())!
    await expect.poll(drawn).toEqual([Math.round(box.x), Math.round(box.x + box.width)])
  }
  // Something opening at the end of the row only moves the panel, which its page has to be told of too.
  const before = (await h.chrome.getByRole('complementary', { name: 'Side in the sidebar' }).boundingBox())!
  await h.chrome.evaluate(() => {
    const more = document.createElement('div')
    more.style.cssText = 'width:60px;flex-shrink:0'
    document.querySelector('[data-testid=page-slot]')!.parentElement!.append(more)
  })
  const after = (await h.chrome.getByRole('complementary', { name: 'Side in the sidebar' }).boundingBox())!
  expect(after.x + after.width).toBe(before.x + before.width - 60)
  await expect
    .poll(() =>
      h.app.evaluate(({ BrowserWindow }) => {
        const all = BrowserWindow.getAllWindows()[0]!.contentView.children as Electron.WebContentsView[]
        const bounds = all.find((view) => view.webContents?.getURL().endsWith('/side'))!.getBounds()
        return bounds.x + bounds.width
      })
    )
    .toBe(Math.round(after.x + after.width))
  await h.close()
  site.server.close()
})
