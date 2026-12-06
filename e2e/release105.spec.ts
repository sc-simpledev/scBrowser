import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launch, newProfile, type Harness } from './app'

/** SCB_SHOTS_OUT=<folder> also saves pictures of what these tests open, light and dark. */
const OUT = process.env.SCB_SHOTS_OUT
if (OUT) mkdirSync(OUT, { recursive: true })
const shot = async (page: Page, name: string) => {
  if (OUT) await page.screenshot({ path: join(OUT, `${name}.png`) })
}

let app: ElectronApplication | null = null
let h: Harness | null = null
test.afterEach(async () => {
  await app?.close().catch(() => undefined)
  await h?.close().catch(() => undefined)
  app = null
  h = null
})

/** The app started as an AppImage that isn't installed, with a home folder of its own. */
async function startAsAppImage(theme: 'light' | 'dark' = 'light') {
  const home = mkdtempSync(join(tmpdir(), 'scb-home-'))
  const appDir = join(home, 'mount')
  mkdirSync(join(appDir, 'usr/share/icons/hicolor/256x256/apps'), { recursive: true })
  writeFileSync(join(appDir, 'usr/share/icons/hicolor/256x256/apps/scterra.png'), 'icon')
  mkdirSync(join(home, 'Downloads'))
  const appImage = join(home, 'Downloads', 'scTerra-1.0.5.AppImage')
  writeFileSync(appImage, 'not really an AppImage')
  const { CHROME_DESKTOP: _desktop, ...inherited } = process.env
  app = await electron.launch({
    args: ['--no-proxy-server', resolve(__dirname, '../apps/desktop')],
    colorScheme: theme,
    env: {
      ...inherited,
      HOME: home,
      XDG_DATA_HOME: join(home, '.local/share'),
      SCB_USER_DATA_DIR: newProfile(),
      SCB_E2E: '1',
      SCTERRA_AI_URL: 'off',
      SCB_INSTALLER_APPIMAGE: appImage,
      SCB_INSTALLER_APPDIR: appDir
    }
  })
  const window = await app.firstWindow()
  await expect(window).toHaveURL(/installer\.html/)
  await window.getByRole('heading', { name: 'Put scTerra in your apps' }).waitFor()
  return { home, appImage, window }
}

test('an AppImage asks to install, then moves itself and joins the apps menu', async () => {
  const { home, appImage, window } = await startAsAppImage()
  await expect(window.getByText('~/Applications/scTerra.AppImage')).toBeVisible()
  await expect(window.getByText('~/Downloads/scTerra-1.0.5.AppImage')).toBeVisible()
  await shot(window, 'installer-light')

  await window.getByRole('button', { name: 'Install', exact: true }).click()
  await expect(window.getByRole('heading', { name: 'scTerra is installed' })).toBeVisible()
  await shot(window, 'installer-done')
  const installed = join(home, 'Applications', 'scTerra.AppImage')
  await expect.poll(() => app!.evaluate(() => (globalThis as any).scbInstalled as string | undefined)).toBe(installed)
  expect(readFileSync(installed, 'utf8')).toBe('not really an AppImage')
  expect(existsSync(appImage)).toBe(false)
  expect(readFileSync(join(home, '.local/share/applications/scterra.desktop'), 'utf8')).toContain(`Exec="${installed}" %U`)
  expect(readFileSync(join(home, '.local/share/icons/hicolor/256x256/apps/scterra.png'), 'utf8')).toBe('icon')

  // The browser opens after, and the install window goes.
  await expect.poll(() => app!.windows().some((page) => page.url().includes('/renderer/index.html'))).toBe(true)
  await expect.poll(() => app!.windows().some((page) => page.url().includes('installer.html'))).toBe(false)
})

test('Not now opens the browser and isn’t asked again', async () => {
  const { window } = await startAsAppImage('dark')
  await shot(window, 'installer-dark')
  await window.getByRole('button', { name: 'Not now' }).last().click()
  await expect.poll(() => app!.windows().some((page) => page.url().includes('/renderer/index.html'))).toBe(true)
  const declined = await app!.evaluate(() => (globalThis as any).scbAi.kv.get('installer:declined'))
  expect(declined).toBe(true)
})

test('a new profile starts with the aurora behind its new tab; an old one doesn’t', async () => {
  h = await launch(newProfile(), [], { SCB_E2E_NEW_PROFILE_FLAGS: '1' })
  const tab = await h.page('newtab')
  await expect(tab.locator('html')).toHaveAttribute('data-flag-aurora', '')
  await expect(tab.locator('.sc-aurora')).toBeVisible()
  await shot(h.chrome, 'first-chrome')
  await shot(tab, 'first-newtab')
  const profile = h.profile
  await h.close()
  h = null

  // Taking the aurora off is kept, rather than coming back on the next start.
  writeFileSync(join(profile, 'flags.json'), '[]')
  h = await launch(profile, [], { SCB_E2E_NEW_PROFILE_FLAGS: '1' })
  const again = await h.page('newtab')
  await expect(again.locator('html')).not.toHaveAttribute('data-flag-aurora', '')
})
