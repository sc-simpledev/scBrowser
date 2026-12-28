import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { activeTab, go, launch, setSetting, type Harness } from './app'

// scTerminal: a shell in a tab, its keys, its sudo and its way to Terra Code. Linux and Macs (Windows' cmd is untested here).
test.skip(process.platform === 'win32', 'scTerminal on Windows runs cmd over pipes, tested by hand')

let h: Harness
test.afterEach(async () => {
  await h?.close()
})

const rows = (page: Page) => page.getByLabel('Terminal').locator('.xterm-rows')

async function openTerminal(folder: string): Promise<Page> {
  h = await launch()
  await go(h, `sc://terminal/?folder=${encodeURIComponent(folder)}`)
  const page = await h.page('sc://terminal')
  await expect(page.getByRole('heading', { name: 'scTerminal' })).toBeVisible()
  await expect(page.getByLabel(`Folder: ${folder}`)).toBeVisible()
  await page.getByLabel('Terminal').locator('.xterm').click()
  return page
}

/** A key as the system would send it to scTerminal's tab, through scTerra's own shortcut handling. */
const keyToTerminal = (key: string, modifiers: ('control' | 'shift')[]) =>
  h.app.evaluate(
    ({ webContents }, { keyCode, modifiers }) => {
      const target = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('sc://terminal'))
      target?.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
      target?.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    },
    { keyCode: key, modifiers }
  )

async function run(page: Page, command: string) {
  await page.keyboard.type(command)
  await page.keyboard.press('Enter')
}

test('sc:terminal opens a shell in the folder asked for, which follows cd, and keeps Ctrl keys for the shell', async () => {
  test.setTimeout(60_000)
  const folder = mkdtempSync(join(tmpdir(), 'scb-term-'))
  mkdirSync(join(folder, 'inner'))
  const page = await openTerminal(folder)
  await run(page, 'echo ready-$((6*7))')
  await expect(rows(page)).toContainText('ready-42', { timeout: 10_000 })
  // scTerminal's own commands come first on its PATH.
  await run(page, 'command -v sudo terra')
  await expect(rows(page)).toContainText('/terminal/bin/sudo')
  await expect(rows(page)).toContainText('/terminal/bin/terra')
  // The header follows the shell into another folder.
  await run(page, 'cd inner')
  await expect(page.getByLabel(`Folder: ${join(folder, 'inner')}`)).toBeVisible({ timeout: 5000 })
  // Ctrl W deletes a word in the shell, as in any terminal, rather than closing the tab.
  const tabsBefore = await h.chrome.getByRole('tab').count()
  await page.keyboard.type('echo kept gone')
  await keyToTerminal('W', ['control'])
  await page.keyboard.type('word')
  await page.keyboard.press('Enter')
  await expect(rows(page)).toContainText('echo kept word')
  await expect(rows(page)).not.toContainText('gone')
  expect(await h.chrome.getByRole('tab').count()).toBe(tabsBefore)
  await expect(activeTab(h)).toContainText('scTerminal')
  // Ctrl Shift W does what Ctrl W does elsewhere.
  await keyToTerminal('W', ['control', 'shift'])
  await expect(h.chrome.getByRole('tab', { name: /scTerminal/ })).toHaveCount(0)
})

test('the address sc:terminal, without slashes, opens it too, in the home folder', async () => {
  h = await launch()
  await go(h, 'sc:terminal')
  const page = await h.page('sc://terminal')
  await expect(page.getByRole('heading', { name: 'scTerminal' })).toBeVisible()
  await expect(page.getByLabel(/^Folder: /)).toBeVisible()
})

test('sudo can be turned off for scTerminal, and is otherwise the computer’s own', async () => {
  test.setTimeout(60_000)
  const page = await openTerminal(mkdtempSync(join(tmpdir(), 'scb-term-')))
  await expect(page.getByRole('button', { name: 'sudo: your computer’s' })).toBeVisible()
  await page.getByRole('button', { name: 'sudo: your computer’s' }).click()
  const picker = page.getByRole('dialog', { name: 'sudo in scTerminal' })
  // Without Remember admin rights, scTerra can't run sudo for you.
  await expect(picker.getByRole('radio', { name: /Don’t ask/ })).toBeDisabled()
  await expect(picker.getByText('These need Remember admin rights, in Settings › About.')).toHaveCount(1)
  await picker.getByRole('radio', { name: /^Off/ }).click()
  await expect(page.getByRole('button', { name: 'sudo: off' })).toBeVisible()
  await page.getByLabel('Terminal').locator('.xterm').click()
  await run(page, 'sudo true; echo "code=$?"')
  await expect(rows(page)).toContainText('sudo is turned off in scTerminal')
  await expect(rows(page)).toContainText('code=1')
  // Back to the computer's own, however the setting changes, and the shell already open follows at once.
  await setSetting(h, { terminalSudo: 'system' })
  await run(page, 'echo "mode=$(cat "$SCTERRA_TERMINAL_DIR/sudo-mode")"')
  await expect(rows(page)).toContainText('mode=system')
  await setSetting(h, { terminalSudo: 'off' })
  await run(page, 'echo "now=$(cat "$SCTERRA_TERMINAL_DIR/sudo-mode")"')
  await expect(rows(page)).toContainText('now=off')
  await page.getByRole('button', { name: 'sudo: off' }).click()
  await page.getByRole('dialog', { name: 'sudo in scTerminal' }).getByRole('radio', { name: /Your computer’s sudo/ }).click()
  await expect(page.getByRole('button', { name: 'sudo: your computer’s' })).toBeVisible()
  await page.getByLabel('Terminal').locator('.xterm').click()
  await run(page, 'echo "last=$(cat "$SCTERRA_TERMINAL_DIR/sudo-mode")"')
  await expect(rows(page)).toContainText('last=system')
})

test('terra and Ask Terra Code open Terra Code in the shell’s folder with words in its box, never sent', async () => {
  test.setTimeout(90_000)
  const folder = mkdtempSync(join(tmpdir(), 'scb-term-'))
  writeFileSync(join(folder, 'a.txt'), 'one\n')
  const page = await openTerminal(folder)
  await run(page, 'printf "Error: boom\\n" | terra why did it fail')
  await expect(rows(page)).toContainText('Opening Terra Code in')
  const code = await h.page('sc://assistant')
  const box = code.getByRole('textbox', { name: 'Describe a change' })
  await expect(box).toHaveValue(/why did it fail[\s\S]*Error: boom/, { timeout: 15_000 })
  // The seed is taken once, and isn't left in the address.
  expect(code.url()).not.toContain('seed=')
  expect(await h.chrome.evaluate(() => window.scb.invoke('settings:get'))).toMatchObject({ coderFolder: folder })
  await code.close()

  // The same written by anything without this terminal's token is only text.
  await page.bringToFront()
  await page.getByLabel('Terminal').locator('.xterm').click()
  const tabs = await h.chrome.getByRole('tab').count()
  await run(page, `printf '\\033]7337;%s\\007' "$(printf 'forged\\n/tmp\\nrm everything' | base64 | tr -d '\\n')"; echo printed-it`)
  await expect(rows(page)).toContainText('printed-it')
  await page.waitForTimeout(800)
  expect(await h.chrome.getByRole('tab').count()).toBe(tabs)

  // Ask Terra Code takes what the terminal last printed.
  await run(page, 'echo needs-a-look')
  await expect(rows(page)).toContainText('needs-a-look')
  await page.getByRole('button', { name: 'Ask Terra Code' }).click()
  const asked = await h.page('sc://assistant')
  await expect(asked.getByRole('textbox', { name: 'Describe a change' })).toHaveValue(/Here's what the terminal printed in [\s\S]*needs-a-look/, { timeout: 15_000 })
})

test('a shell that ends can start again, and Settings has scTerminal’s sudo under About', async () => {
  test.setTimeout(60_000)
  const page = await openTerminal(mkdtempSync(join(tmpdir(), 'scb-term-')))
  await run(page, 'exit 3')
  await expect(page.getByText('The shell ended with code 3.')).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Start again' }).click()
  await page.getByLabel('Terminal').locator('.xterm').click()
  await run(page, 'echo back-$((1+1))')
  await expect(rows(page)).toContainText('back-2', { timeout: 10_000 })

  await go(h, 'sc://settings/#about/scterminal')
  const settings = await h.page('sc://settings')
  const section = settings.locator('#scterminal')
  await expect(section.getByText('scTerminal', { exact: true }).first()).toBeVisible()
  await expect(section.getByRole('radiogroup', { name: 'How sudo works in scTerminal' })).toBeVisible()
  await expect(section.getByRole('radio', { name: /Your computer’s sudo/ })).toHaveAttribute('aria-checked', 'true')
  await expect(section.getByText(/the same as a sudo rule with NOPASSWD/)).toBeVisible()
})

test('Terra Code’s terminal is the same shell: terra fills its box, and it opens in scTerminal', async () => {
  test.setTimeout(60_000)
  const folder = mkdtempSync(join(tmpdir(), 'scb-term-'))
  h = await launch()
  await setSetting(h, { coderFolder: folder })
  await go(h, 'sc://assistant/?mode=code')
  const page = await h.page('sc://assistant')
  await page.getByRole('button', { name: 'Terminal', exact: true }).click()
  const drawer = page.getByRole('region', { name: 'Terminal' })
  await drawer.locator('.xterm').click()
  await run(page, 'terra explain the build')
  await expect(page.getByRole('textbox', { name: 'Describe a change' })).toHaveValue('explain the build', { timeout: 10_000 })
  await drawer.getByRole('button', { name: 'Open a terminal here in scTerminal, in its own tab' }).click()
  const terminal = await h.page('sc://terminal')
  await expect(terminal.getByLabel(`Folder: ${folder}`)).toBeVisible()
})

test('what a program prints in colour reads on light and dark', async () => {
  const page = await openTerminal(mkdtempSync(join(tmpdir(), 'scb-term-')))
  // Yellow, bright yellow, and the blue `ls` gives a folder: made for a black screen, and on white hardly there.
  await run(page, `printf '\\033[33myellow\\033[0m \\033[93mbright\\033[0m \\033[1;34mfolder\\033[0m done\\n'`)
  await expect(rows(page)).toContainText('yellow bright folder done')
  const lowest = () =>
    rows(page).evaluate((all) => {
      const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
      const light = (colour: string) => {
        pen.fillStyle = colour
        pen.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((part) => part / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const under = light(getComputedStyle(document.querySelector('.bg-sidebar')!).backgroundColor)
      const words = [...all.querySelectorAll('span')].filter((span) => /^(yellow|bright|folder)$/.test(span.textContent ?? ''))
      return [words.length, Math.min(...words.map((span) => light(getComputedStyle(span).color)).map((shade) => (Math.max(shade, under) + 0.05) / (Math.min(shade, under) + 0.05)))]
    })
  for (const theme of ['light', 'dark']) {
    await setSetting(h, { theme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await expect.poll(async () => (await lowest())[1]).toBeGreaterThanOrEqual(4.45)
    expect((await lowest())[0]).toBe(3)
  }
})
