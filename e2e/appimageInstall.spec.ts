import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'

/**
 * The packaged AppImage installing itself for real: moved to ~/Applications, added to the apps menu
 * and started again from there. Needs a built AppImage, so it runs only with
 * SCB_E2E_APPIMAGE=apps/desktop/release/<version>/scTerra-<version>.AppImage.
 */
const APPIMAGE = process.env.SCB_E2E_APPIMAGE

/** Whether a process is running the file itself (an AppImage's runtime is the file), not only naming it. */
const running = (path: string) =>
  readdirSync('/proc').some((pid) => {
    try {
      return /^\d+$/.test(pid) && readlinkSync(`/proc/${pid}/exe`) === path
    } catch {
      return false
    }
  })

test('the AppImage installs itself and starts again from ~/Applications', async () => {
  test.skip(!APPIMAGE, 'Set SCB_E2E_APPIMAGE to a built AppImage')
  test.setTimeout(90_000)
  // A home folder of its own, as the owner's computer has the .deb (and so counts as installed).
  const home = mkdtempSync(join(tmpdir(), 'scb-appimage-'))
  mkdirSync(join(home, 'Downloads'))
  const copy = join(home, 'Downloads', 'scTerra-test.AppImage')
  copyFileSync(APPIMAGE!, copy)
  chmodSync(copy, 0o755)
  const installed = join(home, 'Applications', 'scTerra.AppImage')
  const { CHROME_DESKTOP: _desktop, SCB_E2E: _e2e, ...inherited } = process.env
  const app = await electron.launch({
    executablePath: copy,
    args: ['--installer', '--no-proxy-server'],
    env: { ...inherited, HOME: home, XDG_DATA_HOME: join(home, '.local/share'), XDG_CONFIG_HOME: join(home, '.config'), SCTERRA_AI_URL: 'off' }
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
    // The copy in ~/Applications is the one running now.
    await expect.poll(() => running(installed), { timeout: 30_000 }).toBe(true)
  } finally {
    await app.close().catch(() => undefined)
    try {
      execFileSync('pkill', ['-f', installed])
    } catch {
      // Not running.
    }
  }
})
