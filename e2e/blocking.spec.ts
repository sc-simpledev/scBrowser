import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { activeTab, go, launch, titled, type Harness } from './app'

/*
 * Ad and tracker blocking, with made-up rules and servers on this computer. Names ending in .test
 * all lead to the one server, so a page and its "advertiser" can be different sites.
 */
let h: Harness
let server: Server
/** Everything the server was asked for, as `host/path`. */
let reached: string[] = []

type Answer = string | { body: string; type?: string; headers?: Record<string, string | string[]> }

/** Serves pages by path, whatever the host. `PORT` in a page is the server's. */
async function serve(pages: Record<string, Answer>): Promise<(address: string) => string> {
  reached = []
  server = createServer((request, response) => {
    const path = request.url!.split('?')[0]!
    if (path !== '/favicon.ico') reached.push(`${request.headers.host!.replace(/:.*/, '')}${request.url}`)
    const page = pages[path]
    const { body, type = 'text/html', headers = {} } = typeof page === 'string' ? { body: page } : (page ?? { body: 'not found' })
    response.writeHead(page ? 200 : 404, { 'content-type': type, 'access-control-allow-origin': '*', ...headers })
    response.end(body.replaceAll('PORT', String((server.address() as AddressInfo).port)))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  return (address) => `http://${address.replace(/^([^/]*)/, `$1:${port}`)}`
}

test.afterEach(async () => {
  await h.close().catch(() => undefined)
  server.close()
})

/** Stand-ins and scriptlets as uBlock Origin's lists name them, small enough to read. */
const RESOURCES = JSON.stringify({
  scriptlets: [
    { name: 'set-constant.js', aliases: ['set.js'], dependencies: [], body: "function set(name, value) { Object.defineProperty(window, name, { configurable: true, get: () => value, set: () => {} }) }" },
    { name: 'trusted-everything.js', aliases: [], dependencies: [], requiresTrust: true, body: 'function all() { document.title = "taken over" }' }
  ],
  redirects: [
    { name: 'noop.js', aliases: ['noopjs'], contentType: 'application/javascript', body: 'window.standIn = "script"' },
    { name: '1x1.gif', aliases: [], contentType: 'image/gif;base64', body: 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' },
    { name: 'noop.json', aliases: ['noopjson'], contentType: 'application/json', body: '{"stand":"in"}' }
  ]
})

const withRules = (rules: string[]) => launch(undefined, ['--host-resolver-rules=MAP *.test 127.0.0.1'], { SCB_FILTERS: rules.join('\n'), SCB_FILTER_RESOURCES: RESOURCES })

/** Opens a page over plain HTTP, which scTerra would otherwise move to HTTPS first. */
async function open(address: string, lands = address): Promise<Page> {
  await h.chrome.evaluate(() => window.scb.invoke('settings:set', { httpsOnly: false }))
  await go(h, address)
  return h.page(lands)
}
const shield = (count: number) => h.chrome.getByRole('button', { name: `${count} blocked. Turn off for this site` })
const read = <T>(page: Page, name: string) => page.evaluate((key) => (window as never as Record<string, unknown>)[key], name) as Promise<T>

test('hides adverts before the page is drawn, in frames, and the ones added later', async () => {
  const at = await serve({
    '/': titled('Ads', '<div class="ad-slot" id="first">Advert</div><p>Words</p><iframe id="inside" src="/frame"></iframe><iframe id="written" srcdoc="<div class=ad-slot>Advert</div>"></iframe><script>window.atParse = getComputedStyle(document.getElementById("first")).display; addEventListener("load", () => setTimeout(() => { const late = document.createElement("div"); late.className = "late-ad-box"; late.textContent = "Late"; document.body.append(late) }, 300))</script>'),
    '/frame': titled('Frame', '<div class="late-ad-box">Advert</div>')
  })
  h = await withRules(['site.test##.ad-slot', '##.late-ad-box'])
  const page = await open(at('site.test/'))
  expect(await read(page, 'atParse')).toBe('none')
  await expect(page.locator('.late-ad-box')).toHaveCount(1)
  await expect(page.locator('.late-ad-box')).toBeHidden()
  await expect(page.frameLocator('#inside').locator('.late-ad-box')).toBeHidden()
  await expect(page.frameLocator('#written').locator('.ad-slot')).toBeHidden()
  await expect(page.getByText('Words')).toBeVisible()
})

test('runs the lists’ scriptlets before a page’s own scripts, whatever its policy, and only on its site', async () => {
  const strict = { 'content-security-policy': "default-src 'none'; script-src 'nonce-own'; frame-src *" }
  const page = (title: string, more = '') => ({ body: `<!doctype html><title>${title}</title><script nonce="own">window.first = String(window.adblockSeen)</script>${more}`, headers: strict })
  const at = await serve({ '/': page('Player', '<iframe src="http://frame.test:PORT/frame"></iframe>'), '/frame': page('Frame'), '/other': page('Other') })
  h = await withRules(['site.test,frame.test##+js(set-constant, adblockSeen, no)'])
  const first = await open(at('site.test/'))
  expect(await read(first, 'first')).toBe('no')
  const inFrame = () => first.frames().find((one) => one.url().includes('/frame'))?.evaluate(() => (window as never as { first: string }).first)
  await expect.poll(inFrame).toBe('no')
  expect(await read(await open(at('elsewhere.test/other')), 'first')).toBe('undefined')
})

test('gives a page stand-ins for what it’s refused, counted once each', async () => {
  const at = await serve({
    '/': {
      body: `<!doctype html><title>Shop</title><script nonce="own">window.got = {}</script><script nonce="own" src="http://ads.test:PORT/ads.js" onerror=""></script><script nonce="own">
        got.script = window.standIn
        const picture = new Image(); picture.onload = () => (got.picture = picture.naturalWidth); picture.src = 'http://ads.test:PORT/pixel.gif'
        fetch('http://ads.test:PORT/bids.json').then((r) => r.json()).then((bids) => (got.bids = bids.stand))
        fetch('http://ads.test:PORT/plain').catch(() => (got.plain = 'refused'))
      </script>`,
      headers: { 'content-security-policy': "default-src 'self'; script-src 'nonce-own'; img-src http://ads.test:*; connect-src http://ads.test:*" }
    }
  })
  h = await withRules(['||ads.test^', '/ads.js$script,redirect-rule=noopjs', '/pixel.gif$image,redirect=1x1.gif', '/bids.json$xhr,redirect=noopjson'])
  const page = await open(at('shop.test/'))
  await expect.poll(() => read(page, 'got')).toEqual({ script: 'script', picture: 1, bids: 'in', plain: 'refused' })
  expect(reached.filter((address) => address.startsWith('ads.test'))).toEqual([])
  await expect(shield(4)).toBeVisible()
})

test('blocks what a site’s service worker and a frame it writes itself ask for, but nothing scTerra fetches', async () => {
  const at = await serve({
    '/page': titled('Page', `<script>navigator.serviceWorker.register('/worker.js').then(() => navigator.serviceWorker.ready).then(() => (window.working = true))</script><iframe id="written"></iframe><script>const inside = document.getElementById('written').contentDocument; inside.write('<script src="http://ads.test:PORT/written.js"><' + '/script>'); inside.close()</script>`),
    '/worker.js': { body: "addEventListener('activate', () => fetch('http://ads.test:PORT/worker.json').catch(() => fetch('/refused')))", type: 'text/javascript' },
    '/refused': 'noted'
  })
  h = await withRules(['||ads.test^'])
  const page = await open(at('127.0.0.1/page'))
  await expect.poll(() => read(page, 'working')).toBe(true)
  await expect.poll(() => reached).toContain('127.0.0.1/refused')
  expect(reached.filter((address) => address.startsWith('ads.test'))).toEqual([])
  await expect(shield(1)).toBeVisible()
  const own = await h.app.evaluate(({ session }, address) => session.defaultSession.fetch(address, { headers: { referer: 'http://site.test/' } }).then(({ status }) => status), at('ads.test/refused'))
  expect(own).toBe(200)
})

test('only blocks a request where a stand-in would break the site', async () => {
  const at = await serve({ '/': titled('Golf', '<script>window.how = ""</script><script src="http://ads.test:PORT/ads.js" onload="how += 1" onerror="how += 2"></script>') })
  h = await withRules(['/ads.js$script,redirect=noopjs', '@@/ads.js$script,redirect-rule,domain=golf.test'])
  expect(await read(await open(at('golf.test/')), 'how')).toBe('2')
  expect(await read(await open(at('tennis.test/')), 'how')).toBe('1')
})

test('adds a list’s policy to the page’s own', async () => {
  const at = await serve({
    '/': { body: '<!doctype html><title>Before</title><script>document.title = "Popunder"</script><script src="/own.js"></script><img src="http://other.test:PORT/a.gif" onerror="1">', headers: { 'content-security-policy': "img-src 'self'" } },
    '/own.js': { body: 'window.own = "ran"', type: 'text/javascript' }
  })
  h = await withRules(["||site.test^$csp=script-src 'self'"])
  const page = await open(at('site.test/'))
  expect(await read(page, 'own')).toBe('ran')
  expect(await page.title()).toBe('Before')
  // The site's own policy still stands beside it.
  expect(reached).not.toContain('other.test/a.gif')
})

test('hides and removes by an element’s words and what’s around it', async () => {
  const at = await serve({
    '/': titled('News', '<div class="card" id="paid"><span>Sponsored</span> Buy this</div><div class="card" id="news"><span>Today</span> A story</div><dialog open id="wall">Turn off your ad blocker</dialog><script>setTimeout(() => { const more = document.createElement("div"); more.className = "card"; more.id = "later"; more.innerHTML = "<span>Sponsored</span> And this"; document.body.append(more) }, 400)</script>')
  })
  h = await withRules(['news.test##.card > span:has-text(/^Sponsored$/):upward(1)', 'news.test##dialog:has-text(ad blocker):remove()'])
  const page = await open(at('news.test/'))
  await expect(page.locator('#paid')).toBeHidden()
  await expect(page.locator('#later')).toHaveCount(1)
  await expect(page.locator('#later')).toBeHidden()
  await expect(page.locator('#wall')).toHaveCount(0)
  await expect(page.locator('#news')).toBeVisible()
})

test('leaves alone what the lists say to, and everything on a site it’s turned off for', async () => {
  const body = '<div class="ad-slot">Advert</div><iframe src="http://frame.test:PORT/frame"></iframe><script>window.seen = String(window.adblockSeen)</script><script src="http://ads.test:PORT/ads.js"></script>'
  const at = await serve({ '/page': titled('Page', body), '/kept': titled('Kept', body), '/own': titled('Own', '<div class="ad-slot">Advert</div><div class="own-ad">Advert</div>'), '/frame': titled('Frame', '<div class="ad-slot">Advert</div><script src="http://ads.test:PORT/frame.js"></script>'), '/ads.js': { body: 'window.ads = "ran"', type: 'text/javascript' }, '/frame.js': { body: 'window.ads = "ran"', type: 'text/javascript' } })
  h = await withRules(['##.ad-slot', '||ads.test^', 'site.test##+js(set-constant, adblockSeen, no)', '@@/kept|$document', '@@||generic.test^$generichide', 'generic.test##.own-ad'])
  const kept = await open(at('site.test/kept'))
  await expect(kept.locator('.ad-slot')).toBeVisible()
  expect(await read(kept, 'ads')).toBe('ran')

  const generic = await open(at('generic.test/own'))
  await expect(generic.locator('.ad-slot')).toBeVisible()
  await expect(generic.locator('.own-ad')).toBeHidden()

  const page = await open(at('site.test/page'))
  await expect(page.locator('.ad-slot')).toBeHidden()
  expect(await read(page, 'seen')).toBe('no')
  await expect(page.frameLocator('iframe').locator('.ad-slot')).toBeHidden()
  await shield(2).click()
  await expect(h.chrome.getByRole('button', { name: 'Tracking protection is off here' })).toBeVisible()
  await expect(page.locator('.ad-slot')).toBeVisible()
  await expect(page.frameLocator('iframe').locator('.ad-slot')).toBeVisible()
  expect([await read(page, 'ads'), await read(page, 'seen')]).toEqual(['ran', 'undefined'])
  expect(await page.frames().find((one) => one.url().includes('/frame'))!.evaluate(() => (window as never as { ads?: string }).ads)).toBe('ran')
})

test('takes off the tags the lists know, and leaves the rest of the address as written', async () => {
  const at = await serve({ '/': titled('Item'), '/other': titled('Other') })
  h = await withRules(['||shop.test^$removeparam=campaign', '$removeparam=clickref'])
  await open(at('shop.test/?id=a%2Fb+c&campaign=x&clickref=1&n='), 'shop.test')
  await expect.poll(() => reached.at(-1)).toBe('shop.test/?id=a%2Fb+c&n=')
  await go(h, at('other.test/other?campaign=x&clickref=1'))
  await expect.poll(() => reached.at(-1)).toBe('other.test/other?campaign=x')
})

test('stops a page’s advert windows, straight away and once they turn out to be one', async () => {
  const at = await serve({
    '/': titled('Films', `<button onclick="window.open('http://ads.test:PORT/win')">Play</button><button onclick="const w = window.open('about:blank'); setTimeout(() => (w.location = 'http://hop.test:PORT/go'), 200)">Next</button><a href="http://ads.test:PORT/win?asked">Advert</a><a target="_blank" href="http://good.test:PORT/good">Good</a>`),
    '/win': titled('You won'),
    '/go': { body: '<script>location = "http://ads.test:PORT/win?hop"</script>' },
    '/good': titled('Good page')
  })
  h = await withRules(['||ads.test^$popup'])
  const page = await open(at('films.test/'))
  const tabs = h.chrome.getByRole('tab')
  const before = await tabs.count()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(h.chrome.getByRole('button', { name: 'Pop-up blocked' })).toBeVisible()
  await expect(shield(1)).toBeVisible()
  await expect(tabs).toHaveCount(before)

  await page.getByRole('button', { name: 'Next' }).click()
  await expect(h.chrome.getByRole('button', { name: '2 pop-ups blocked' })).toBeVisible()
  await expect(tabs).toHaveCount(before)
  await expect(activeTab(h)).toHaveText('Films')
  await expect(shield(2)).toBeVisible()
  expect(reached.filter((address) => address.startsWith('ads.test'))).toEqual([])

  // Asked for with the middle button, or a page nobody minds.
  await page.getByRole('link', { name: 'Advert' }).click({ button: 'middle' })
  await expect(h.chrome.getByRole('tab', { name: 'You won' })).toBeVisible()
  await page.getByRole('link', { name: 'Good' }).click()
  await expect(activeTab(h)).toHaveText('Good page')
})

test('the person’s own rules are checked as they’re typed, and work as soon as they’re saved', async () => {
  const at = await serve({ '/page': titled('Page', '<div class="promo">Buy</div><script src="http://extra.test:PORT/extra.js"></script>') })
  h = await withRules(['||ads.test^'])
  const page = await open(at('site.test/page'))
  await expect(page.locator('.promo')).toBeVisible()

  await h.chrome.evaluate(() => window.scb.invoke('tabs:create', 'sc://settings/#privacy'))
  const settings = await h.page('sc://settings')
  await settings.locator('#set-blockingRules').getByRole('button', { name: 'Add' }).click()
  const box = settings.getByRole('textbox', { name: 'Your own blocking rules' })
  await box.fill('! Mine\n||extra.test^\nsite.test##.promo\n||x.test^$nonsense')
  await expect(settings.getByText('Line 4: scTerra doesn’t know the option nonsense.')).toBeVisible()
  await settings.getByRole('button', { name: 'Save' }).click()
  await expect(settings.locator('#set-blockingRules')).toContainText('3 rules, 1 of them can’t be used.')
  // One press on a cross mustn't throw away what somebody wrote.
  await expect(settings.getByRole('button', { name: /^Reset Your own/ })).toHaveCount(0)

  reached = []
  await go(h, at('site.test/page?again'))
  const again = await h.page('/page?again')
  await expect(again.locator('.promo')).toBeHidden()
  await expect(shield(1)).toBeVisible()
  expect(reached.some((address) => address.startsWith('extra.test'))).toBe(false)
})

test('turning protection off stops all of it, and the two choices under it go', async () => {
  const at = await serve({ '/page': titled('Page', '<div class="ad-slot">Ad</div><script src="http://ads.test:PORT/ads.js"></script>'), '/ads.js': { body: 'window.ads = "ran"', type: 'text/javascript' } })
  h = await withRules(['||ads.test^', '##.ad-slot'])
  await h.chrome.evaluate(() => window.scb.invoke('tabs:create', 'sc://settings/#privacy'))
  const settings = await h.page('sc://settings')
  await expect(settings.getByText('Ads in other languages')).toBeVisible()
  await settings.getByRole('button', { name: 'Choose' }).click()
  await settings.getByRole('button', { name: 'German', exact: true }).click()
  await expect(settings.locator('#set-blockingLanguages')).toContainText('German.')
  await settings.getByRole('combobox', { name: 'Tracking protection' }).selectOption('off')
  await expect(settings.getByText('Ads in other languages')).toHaveCount(0)
  await expect(settings.getByText('Your own blocking rules')).toHaveCount(0)
  const page = await open(at('site.test/page'))
  await expect(page.locator('.ad-slot')).toBeVisible()
  expect(await read(page, 'ads')).toBe('ran')
})

test('a part the person hid on a site is gone before the page is drawn', async () => {
  const at = await serve({ '/page': titled('Page', `<div id="bar">Bar</div><script>window.seen = []; const note = () => { seen.push(getComputedStyle(document.getElementById('bar')).display); if (seen.length < 20) requestAnimationFrame(note) }; requestAnimationFrame(note)</script>`) })
  h = await withRules(['||ads.test^'])
  await h.chrome.evaluate(() => window.scb.invoke('settings:set', { hiddenElements: { 'site.test': ['#bar'] } }))
  const page = await open(at('site.test/page'))
  await expect.poll(async () => (await read<string[]>(page, 'seen')).length).toBe(20)
  expect(new Set(await read<string[]>(page, 'seen'))).toEqual(new Set(['none']))
})

test('a page with a hundred frames has every advert in them hidden', async () => {
  const at = await serve({
    '/': titled('Frames', `<script>
      for (let i = 0; i < 100; i++) {
        const frame = document.createElement('iframe')
        frame.srcdoc = '<p class="a' + i + ' b' + i + '">x</p><script>setTimeout(() => { document.body.insertAdjacentHTML("beforeend", "<p class=c' + i + '>y</p>"); setTimeout(() => document.body.insertAdjacentHTML("beforeend", "<div class=late-ad-box>Advert</div>"), 60) }, 60)<' + '/script>'
        document.body.append(frame)
      }
      window.showing = () => [...document.querySelectorAll('iframe')].map((one) => one.contentDocument?.querySelector('.late-ad-box')).map((ad) => (ad ? getComputedStyle(ad).display : 'missing'))</script>`)
  })
  h = await withRules(['##.late-ad-box'])
  const page = await open(at('site.test/'))
  await expect.poll(() => page.evaluate(() => (window as never as { showing: () => string[] }).showing().filter((one) => one === 'none').length), { timeout: 15_000 }).toBe(100)
})

test('frames that vanish as they ask, and a page that never stops changing, hold nothing up', async () => {
  const at = await serve({
    '/': titled('Restless', `<div class="late-ad-box">Advert</div><script>
      let turns = 0
      const churn = () => {
        const frame = document.createElement('iframe')
        frame.src = '/inner'
        document.body.append(frame)
        fetch('/fine?' + turns)
        setTimeout(() => frame.remove(), turns % 40)
        const box = document.createElement('div')
        for (let i = 0; i < 300; i++) { const one = document.createElement('i'); one.className = 'n' + turns + 'x' + i; box.append(one) }
        document.body.append(box)
        if (turns > 20) document.body.querySelector('div[data-old]')?.remove()
        box.dataset.old = ''
        if (++turns < 300) setTimeout(churn, 5)
        else fetch('/fine').then((answer) => answer.text()).then((text) => (window.done = text))
      }
      churn()</script>`),
    '/inner': '<div class="late-ad-box">Advert</div><script src="/tracker.js"></script><img src="/pic"><script>fetch("/asked")</script>',
    '/fine': { body: 'answered', type: 'text/plain' }
  })
  h = await withRules(['##.late-ad-box', '/tracker.js'])
  const page = await open(at('site.test/'))
  // The main process answers the browser's own window throughout.
  const slowest = await h.app.evaluate(async () => {
    let worst = 0
    for (let turn = 0; turn < 150; turn++) {
      const from = performance.now()
      await new Promise((done) => setTimeout(done, 10))
      worst = Math.max(worst, performance.now() - from - 10)
    }
    return worst
  })
  await expect.poll(() => read<string>(page, 'done'), { timeout: 20_000 }).toBe('answered')
  await expect(page.locator('body > .late-ad-box')).toBeHidden()
  expect(reached.filter((address) => address.includes('tracker'))).toEqual([])
  test.info().annotations.push({ type: 'slowest', description: `${slowest.toFixed(0)} ms` })
  expect(slowest).toBeLessThan(1000)
})

test('a private window hides and blocks the same', async () => {
  const at = await serve({ '/': titled('Private', '<div class="ad-slot">Advert</div><script src="/tracker.js"></script>'), '/tracker.js': { body: 'window.tracked = true', type: 'text/javascript' } })
  h = await launch(undefined, [`--private=${mkdtempSync(join(tmpdir(), 'scterra-private-'))}`, '--host-resolver-rules=MAP *.test 127.0.0.1'], { SCB_FILTERS: '##.ad-slot\n/tracker.js', SCB_FILTER_RESOURCES: RESOURCES })
  const page = await open(at('site.test/'))
  await expect(page.locator('.ad-slot')).toBeHidden()
  expect(await read(page, 'tracked')).toBeUndefined()
  await expect(shield(1)).toBeVisible()
})
