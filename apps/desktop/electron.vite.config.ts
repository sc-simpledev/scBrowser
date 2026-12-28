import { copyFileSync, cpSync, mkdirSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

/** The strict CSP in our HTML blocks Vite's dev client, so it only ships in production builds. */
const stripCspInDev = (): Plugin => ({
  name: 'scb-strip-csp-in-dev',
  apply: 'serve',
  transformIndexHtml: (html) => html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, '')
})

/** The extension libraries look for their page scripts next to the bundled main process. */
const copyExtensionPreloads = (): Plugin => ({
  name: 'scb-copy-extension-preloads',
  closeBundle() {
    const out = resolve(__dirname, 'out/main')
    mkdirSync(out, { recursive: true })
    const { resolve: find } = createRequire(__filename)
    copyFileSync(find('electron-chrome-extensions/preload'), resolve(out, 'chrome-extension-api.preload.js'))
    copyFileSync(find('electron-chrome-web-store/preload'), resolve(out, 'chrome-web-store.preload.js'))
  }
})

/**
 * The Web Store library prefers Node's fetch, which knows nothing of the VPN: installs and update checks
 * told Google the real address, and failed where only the VPN reaches it. This leaves it Electron's own,
 * which goes as tabs do. (Its note gives a crash in net.fetch as the reason; scTerra's own requests use that.)
 */
const storeThroughBrowser = (): Plugin => ({
  name: 'scb-store-through-browser',
  transform(code, id) {
    if (!/electron-chrome-web-store[\\/]dist[\\/]/.test(id)) return
    const preferred = /globalThis\.fetch \|\| (?=\w+?\??\.fetch)/
    if (!preferred.test(code)) throw new Error('electron-chrome-web-store no longer picks its fetch the way storeThroughBrowser expects')
    return { code: code.replace(preferred, ''), map: null }
  }
})

/** Text recognition runs from files in the app, so scans never go anywhere. Vite serves this folder as it is. */
const copyOcrFiles = (): Plugin => ({
  name: 'scb-copy-ocr-files',
  buildStart() {
    const out = resolve(__dirname, 'src/renderer/public/ocr')
    mkdirSync(out, { recursive: true })
    const { resolve: find } = createRequire(__filename)
    const core = dirname(find('tesseract.js-core/package.json'))
    copyFileSync(join(dirname(find('tesseract.js/package.json')), 'dist/worker.min.js'), join(out, 'worker.min.js'))
    copyFileSync(join(dirname(find('@tesseract.js-data/eng/package.json')), '4.0.0/eng.traineddata.gz'), join(out, 'eng.traineddata.gz'))
    for (const file of readdirSync(core).filter((name) => name.endsWith('lstm.wasm.js'))) copyFileSync(join(core, file), join(out, file))
  }
})

/** What the PDF viewer needs beside its code, for documents that don't carry their own letters and for scans' picture formats. */
const copyPdfFiles = (): Plugin => ({
  name: 'scb-copy-pdf-files',
  buildStart() {
    const from = dirname(createRequire(__filename).resolve('pdfjs-dist/package.json'))
    for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs'])
      cpSync(join(from, folder), resolve(__dirname, 'src/renderer/public/pdfjs', folder), { recursive: true, filter: (file) => !file.includes('quickjs') })
  }
})

// Everything (including workspace packages) is listed under devDependencies, so
// electron-vite bundles it rather than leaving it as a runtime `require`.
export default defineConfig(({ command }) => ({
  main: {
    plugins: [copyExtensionPreloads(), storeThroughBrowser()],
    // A release is a production build: the extension libraries otherwise print a "Cannot find module"
    // at every start on the way to the copy beside the bundle, and tell the Web Store's update
    // server they're a development copy.
    ...(command === 'build' ? { define: { 'process.env.NODE_ENV': JSON.stringify('production') } } : {}),
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') }
      }
    }
  },
  preload: {
    build: {
      // Sandboxed preloads can't load shared chunks, so each entry is bundled on its own.
      isolatedEntries: true,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          overlay: resolve(__dirname, 'src/preload/overlay.ts'),
          internal: resolve(__dirname, 'src/preload/internal.ts'),
          blocking: resolve(__dirname, 'src/preload/blocking.ts'),
          extensions: resolve(__dirname, 'src/preload/extensions.ts'),
          qrReader: resolve(__dirname, 'src/preload/qrReader.ts'),
          installer: resolve(__dirname, 'src/preload/installer.ts')
        }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), tailwindcss(), stripCspInDev(), copyOcrFiles(), copyPdfFiles()],
    build: {
      minify: true,
      rollupOptions: {
        // Fonts keep their names, as pages built in the main process ask for them (standaloneLooks in packages/ui).
        output: { assetFileNames: ({ names }) => (names[0]?.endsWith('.woff2') ? 'assets/[name][extname]' : 'assets/[name]-[hash][extname]') },
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          overlay: resolve(__dirname, 'src/renderer/overlay.html'),
          internal: resolve(__dirname, 'src/renderer/internal.html'),
          installer: resolve(__dirname, 'src/renderer/installer.html')
        }
      }
    }
  }
}))
