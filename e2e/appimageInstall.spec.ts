import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'

/**
 * The packaged AppImage installing itself for real: moved to ~/Applications, added to the apps menu
 * and started again from there. Needs a built AppImage, so it runs only with
 * SCB_E2E_APPIMAGE=apps/desktop/release/<version>/scTerra-<version>.AppImage.
 */
const APPIMAGE = process.env.SCB_E2E_APPIMAGE

/** A home folder of its own, as the owner's computer has the .deb (and so counts as installed). */
function newHome() {
  const home = mkdtempSync(join(tmpdir(), 'scb-appimage-'))
  const { CHROME_DESKTOP: _desktop, SCB_E2E: _e2e, ...inherited } = process.env
  return { home, env: { ...inherited, HOME: home, XDG_DATA_HOME: join(home, '.local/share'), XDG_CONFIG_HOME: join(home, '.config'), SCTERRA_AI_URL: 'off' } }
}

/**
 * Whether a copy started again is up, by asking it for its pages: Playwright's debugging port goes along
 * with the other arguments, and each copy writes down its own. A process list can't tell, as the old copy's
 * outlives it for a moment and shows the file's new place.
 */
async function answers(home: string): Promise<boolean> {
  try {
    const [port] = readFileSync(join(home, '.config/scTerra/DevToolsActivePort'), 'utf8').split('\n')
    const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) })).json()) as { url: string }[]
    return pages.some((page) => page.url.includes('/renderer/index.html'))
  } catch {
    return false
  }
}

/** Closes what was started again, which Playwright doesn't know of. */
function closeAll(home: string): void {
  try {
    execFileSync('pkill', ['-f', home])
  } catch {
    // Not running.
  }
}

test('the AppImage installs itself and starts again from ~/Applications', async () => {
  test.skip(!APPIMAGE, 'Set SCB_E2E_APPIMAGE to a built AppImage')
  test.setTimeout(90_000)
  const { home, env } = newHome()
  mkdirSync(join(home, 'Downloads'))
  const copy = join(home, 'Downloads', 'scTerra-test.AppImage')
  copyFileSync(APPIMAGE!, copy)
  chmodSync(copy, 0o755)
  const installed = join(home, 'Applications', 'scTerra.AppImage')
  const app = await electron.launch({
    executablePath: copy,
    args: ['--installer', '--no-proxy-server'],
    env
  })
  try {
    const window = await app.firstWindow()
    await expect(window).toHaveURL(/installer\.html/)
    await expect(window.getByText('~/Downloads/scTerra-test.AppImage')).toBeVisible()
    const exited = new Promise((resolve) => app.process().once('exit', resolve))
    await window.getByRole('button', { name: 'Install', exact: true }).click()
    await expect(window.getByRole('heading', { name: 'scTerra is installed' })).toBeVisible()
    await exited

    expect(existsSync(installed)).toBe(true)
    expect(existsSync(copy)).toBe(false)
    expect(readFileSync(join(home, '.local/share/applications/scterra.desktop'), 'utf8')).toContain(`Exec="${installed}" %U`)
    expect(existsSync(join(home, '.local/share/icons/hicolor/512x512/apps/scterra.png'))).toBe(true)
    // The copy in ~/Applications comes up by itself, and stays up.
    await expect.poll(() => answers(home), { timeout: 30_000 }).toBe(true)
    await new Promise((later) => setTimeout(later, 2000))
    expect(await answers(home)).toBe(true)
  } finally {
    await app.close().catch(() => undefined)
    closeAll(home)
  }
})

test('Restart brings the AppImage back', async () => {
  test.skip(!APPIMAGE, 'Set SCB_E2E_APPIMAGE to a built AppImage')
  test.setTimeout(90_000)
  const { home, env } = newHome()
  const copy = join(home, 'scTerra.AppImage')
  copyFileSync(APPIMAGE!, copy)
  chmodSync(copy, 0o755)
  // In the apps menu already, so it opens the browser rather than the installer.
  mkdirSync(join(home, '.local/share/applications'), { recursive: true })
  writeFileSync(join(home, '.local/share/applications/scterra.desktop'), '[Desktop Entry]\nName=scTerra\n')
  const app = await electron.launch({ executablePath: copy, args: ['--no-proxy-server'], env })
  try {
    await expect.poll(() => app.windows().some((page) => page.url().startsWith('sc://')), { timeout: 20_000 }).toBe(true)
    const exited = new Promise((resolve) => app.process().once('exit', resolve))
    await app
      .windows()
      .find((page) => page.url().startsWith('sc://'))!
      .evaluate(() => void window.scbInternal.invoke('browser:restart'))
      .catch(() => undefined)
    await exited
    await expect.poll(() => answers(home), { timeout: 30_000 }).toBe(true)
    await new Promise((later) => setTimeout(later, 2000))
    expect(await answers(home)).toBe(true)
  } finally {
    await app.close().catch(() => undefined)
    closeAll(home)
  }
})
