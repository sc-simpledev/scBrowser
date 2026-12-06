/*
 * Renders the installers' pictures from build/art/installer-art.html and saves them in build/:
 * installerSidebar.bmp and installerHeader.bmp for the Windows installer (24-bit, as NSIS wants),
 * and background.png and background@2x.png for the Mac disk image. Run it with Electron, no window:
 *
 *   node_modules/.bin/electron apps/desktop/scripts/installer-art.cjs
 */
const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

app.commandLine.appendSwitch('force-device-scale-factor', '1')

const build = join(__dirname, '..', 'build')
const page = join(build, 'art', 'installer-art.html')

const PIECES = [
  { piece: 'sidebar', width: 164, height: 314, zoom: 1, file: 'installerSidebar.bmp' },
  { piece: 'header', width: 150, height: 57, zoom: 1, file: 'installerHeader.bmp' },
  { piece: 'dmg', width: 540, height: 380, zoom: 1, file: 'background.png' },
  { piece: 'dmg', width: 540, height: 380, zoom: 2, file: 'background@2x.png' }
]

/** A bottom-up 24-bit BMP from Electron's BGRA bitmap, as NSIS can't read PNGs or alpha. */
function bmp(bitmap, width, height) {
  const row = Math.ceil((width * 3) / 4) * 4
  const out = Buffer.alloc(54 + row * height)
  out.write('BM', 0)
  out.writeUInt32LE(out.length, 2)
  out.writeUInt32LE(54, 10)
  out.writeUInt32LE(40, 14)
  out.writeInt32LE(width, 18)
  out.writeInt32LE(height, 22)
  out.writeUInt16LE(1, 26)
  out.writeUInt16LE(24, 28)
  out.writeUInt32LE(row * height, 34)
  out.writeInt32LE(2835, 38)
  out.writeInt32LE(2835, 42)
  for (let y = 0; y < height; y++) {
    const target = 54 + (height - 1 - y) * row
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4
      out[target + x * 3] = bitmap[from]
      out[target + x * 3 + 1] = bitmap[from + 1]
      out[target + x * 3 + 2] = bitmap[from + 2]
    }
  }
  return out
}

async function render(window, { piece, width, height, zoom, file }) {
  window.setContentSize(width * zoom, height * zoom)
  window.webContents.setZoomFactor(zoom)
  // A file address with only its query changed is a fragment-free reload, which Chromium can refuse
  // while the last load settles, so each piece gets its own hash as well.
  await window.loadURL(`${pathToFileURL(page)}?piece=${piece}#${file}`)
  window.webContents.setZoomFactor(zoom)
  await window.webContents.executeJavaScript(
    "new Promise((done) => { const wait = () => document.body.hasAttribute('data-ready') ? setTimeout(done, 150) : setTimeout(wait, 30); wait() })"
  )
  const image = (await window.webContents.capturePage({ x: 0, y: 0, width: width * zoom, height: height * zoom })).resize({
    width: width * zoom,
    height: height * zoom,
    quality: 'best'
  })
  const target = join(build, file)
  if (file.endsWith('.bmp')) writeFileSync(target, bmp(image.toBitmap(), width * zoom, height * zoom))
  else writeFileSync(target, image.toPNG())
  console.log(`${file} ${width * zoom}×${height * zoom}`)
}

app.whenReady().then(async () => {
  try {
    const window = new BrowserWindow({ width: 600, height: 400, show: false, useContentSize: true, webPreferences: { offscreen: true } })
    for (const piece of PIECES) await render(window, piece)
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
