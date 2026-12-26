import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { activeTab, go, launch, serveSite, titled, type Harness, type Site } from './app'

/** A private window goes through the main window's VPN (1.2.3). Two copies of the app, as in real use. */

let main: Harness
let secret: Harness | undefined
let site: Site
let proxy: Server
let asked: string[]

test.beforeEach(async () => {
  asked = []
  proxy = createServer((req, res) => {
    asked.push(req.url ?? '')
    if (req.url?.endsWith('/generate_204')) return void res.writeHead(204).end()
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Through the VPN</title>')
  })
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done))
  site = await serveSite({ '/direct': titled('Straight there') })
  main = await launch()
  await main.app.evaluate((_, port) => (globalThis as any).scbVpn.add(`http://127.0.0.1:${port}#Sydney`, null), (proxy.address() as AddressInfo).port)
})

test.afterEach(async () => {
  await secret?.close().catch(() => undefined)
  secret = undefined
  await main.close().catch(() => undefined)
  proxy.closeAllConnections()
  proxy.close()
  site.server.close()
})

const vpn = (on: boolean) => main.app.evaluate((_, on) => (globalThis as any).scbVpn.setEnabled(on), on)
/** As `openPrivateWindow` does, but started by the test so it can be looked into. */
async function openPrivate(settings: Record<string, unknown> = {}) {
  const route = await main.app.evaluate(() => (globalThis as any).scbCore.privateRoute() as string)
  const dir = mkdtempSync(join(tmpdir(), 'scterra-private-'))
  writeFileSync(join(dir, 'seed.json'), JSON.stringify({ route, settings: { httpsOnly: false, newTab: { widgets: [{ id: 'search', size: 'full' }] }, ...settings }, bookmarks: [] }))
  secret = await launch(undefined, [`--private=${dir}`])
  return secret
}
const button = (state: string) => secret!.chrome.getByRole('button', { name: `VPN: ${state}` })

test('it goes through the VPN from the first page, and follows it off and on', async () => {
  await vpn(true)
  const h = await openPrivate()
  await expect(button('on, Sydney')).toBeVisible()
  await expect((await h.page('sc://newtab')).getByText('Pages here go through your main window’s VPN (Sydney).')).toBeVisible()
  await go(h, 'http://somewhere.example/first')
  await expect(activeTab(h)).toContainText('Through the VPN')
  expect(asked.some((url) => url.includes('somewhere.example/first'))).toBe(true)

  await vpn(false)
  await expect(button('off')).toBeVisible()
  await go(h, site.url('/direct'))
  await expect(activeTab(h)).toContainText('Straight there')
  await vpn(true)
  await expect(button('on, Sydney')).toBeVisible()
  await go(h, 'http://somewhere.example/again')
  await expect(activeTab(h)).toContainText('Through the VPN')
})

test('its pages wait once the main window has closed, until told to carry on without it', async () => {
  await vpn(true)
  const h = await openPrivate()
  await expect(button('on, Sydney')).toBeVisible()
  await main.close()
  await expect(button('The VPN stopped with your main window, so pages won’t load here.').or(button('problem'))).toBeVisible()
  await go(h, site.url('/direct'))
  await expect.poll(() => h.app.evaluate(() => (globalThis as any).scbTabs.active.url as string)).toContain('sc://error')
  await go(h, 'sc://newtab')
  const page = await h.page('sc://newtab')
  await page.getByRole('button', { name: 'Carry on without it' }).click()
  await expect(button('problem')).toHaveCount(0)
  await go(h, site.url('/direct'))
  await expect(activeTab(h)).toContainText('Straight there')
})

test('it can be left out of the VPN, and says nothing of one', async () => {
  await main.chrome.evaluate(() => window.scb.invoke('settings:set', { vpnPrivateWindows: false }))
  await vpn(true)
  const h = await openPrivate()
  await expect((await h.page('sc://newtab')).getByText('This window is private')).toBeVisible()
  await expect(h.chrome.getByRole('button', { name: /^VPN/ })).toHaveCount(0)
  await go(h, site.url('/direct'))
  await expect(activeTab(h)).toContainText('Straight there')
})
