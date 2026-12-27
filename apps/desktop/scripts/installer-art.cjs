/*
 * Renders the installers' pictures from build/art/installer-art.html:
 *
 * - The Windows setup window's logo, buttons, link and check, light and dark, at every screen scale Windows
 *   offers, as PNGs in build/setup/<theme>-<scale>/ (the setup opens them with Windows' own GDI+, as
 *   NSIS only reads BMPs, which would be 6 MB here). It also writes
 *   build/setup/art.nsh, which unpacks the set a computer needs (build/installer.nsh uses it).
 * - The Mac disk image's background.png and background@2x.png.
 *
 * Run it with Electron, no window (CHROME_DESKTOP unset, on a screen or a virtual one):
 *
 *   node_modules/.bin/electron apps/desktop/scripts/installer-art.cjs
 */
const { app, BrowserWindow } = require('electron')
const { mkdirSync, readdirSync, rmSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

app.commandLine.appendSwitch('force-device-scale-factor', '1')

const build = join(__dirname, '..', 'build')
const setup = join(build, 'setup')
const page = join(build, 'art', 'installer-art.html')

/** Windows' display scales, as percentages. The setup picks the nearest one at or under the screen's. */
const SCALES = [100, 125, 150, 175, 200, 250, 300]
const THEMES = ['light', 'dark']

let loads = 0
async function load(window, query, zoom) {
  window.webContents.setZoomFactor(zoom)
  // A file address with only its query changed can be refused while the last load settles, so each
  // load gets its own hash as well.
  await window.loadURL(`${pathToFileURL(page)}?${query}#${++loads}`)
  window.webContents.setZoomFactor(zoom)
  await window.webContents.executeJavaScript(
    "new Promise((done) => { const wait = () => document.body.hasAttribute('data-ready') ? setTimeout(done, 150) : setTimeout(wait, 30); wait() })"
  )
}

async function renderSetup(window, theme, scale) {
  const zoom = scale / 100
  await load(window, `piece=setup&theme=${theme}`, zoom)
  const names = await window.webContents.executeJavaScript("[...document.querySelectorAll('[data-name]')].map((e) => e.dataset.name)")
  const folder = join(setup, `${theme}-${scale}`)
  mkdirSync(folder, { recursive: true })
  // One piece at a time at the top left, so a small screen never cuts the sheet short.
  for (const name of names) {
    const { x, y, width, height } = await window.webContents.executeJavaScript(
      `new Promise((done) => { for (const e of document.querySelectorAll('[data-name]')) e.style.display = e.dataset.name === ${JSON.stringify(name)} ? '' : 'none'; requestAnimationFrame(() => requestAnimationFrame(() => { const r = document.querySelector('[data-name=${JSON.stringify(name)}]').getBoundingClientRect(); done({ x: r.x, y: r.y, width: r.width, height: r.height }) })) })`
    )
    const rect = { x: Math.round(x * zoom), y: Math.round(y * zoom), width: Math.round(width * zoom), height: Math.round(height * zoom) }
    writeFileSync(join(folder, `${name}.png`), (await window.webContents.capturePage(rect)).toPNG())
  }
  console.log(`setup ${theme}-${scale}: ${names.length} pictures`)
}

async function renderDmg(window, zoom, file) {
  window.setContentSize(540 * zoom, 380 * zoom)
  await load(window, 'piece=dmg', zoom)
  const image = await window.webContents.capturePage({ x: 0, y: 0, width: 540 * zoom, height: 380 * zoom })
  writeFileSync(join(build, file), image.toPNG())
  console.log(`${file} ${540 * zoom}×${380 * zoom}`)
}

/**
 * build/setup/art.nsh: unpacks one theme and scale's pictures as $PLUGINSDIR\sc-<name>.png. Each file
 * is named on its own (no SetOutPath), so the setup's working folder never moves into $PLUGINSDIR.
 */
function writeUnpacker() {
  const names = readdirSync(join(setup, 'light-100')).filter((name) => name.endsWith('.png')).sort()
  const lines = [
    '; Written by scripts/installer-art.cjs: do not edit. Unpacks the pictures for the theme and scale',
    '; in $scTheme and $scScale (build/installer.nsh picks them) as $PLUGINSDIR\\sc-<name>.png.',
    '!macro scUnpackArt',
    '  ${Switch} "$scTheme-$scScale"'
  ]
  for (const theme of THEMES) {
    for (const scale of SCALES) {
      lines.push(`    \${Case} "${theme}-${scale}"`)
      for (const name of names) lines.push(`      File "/oname=$PLUGINSDIR\\sc-${name}" "\${BUILD_RESOURCES_DIR}\\setup\\${theme}-${scale}\\${name}"`)
      lines.push('      ${Break}')
    }
  }
  lines.push('  ${EndSwitch}', '!macroend', '')
  writeFileSync(join(setup, 'art.nsh'), lines.join('\n'))
}

app.whenReady().then(async () => {
  try {
    for (const theme of THEMES) for (const scale of SCALES) rmSync(join(setup, `${theme}-${scale}`), { recursive: true, force: true })
    const window = new BrowserWindow({ width: 600, height: 400, show: false, useContentSize: true, webPreferences: { offscreen: true } })
    for (const theme of THEMES) for (const scale of SCALES) await renderSetup(window, theme, scale)
    await renderDmg(window, 1, 'background.png')
    await renderDmg(window, 2, 'background@2x.png')
    writeUnpacker()
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
