import { expect, test, type Page } from '@playwright/test'
import { go, launch, type Harness } from './app'

let h: Harness
test.afterEach(() => h.close())

/** Presses it once, which only asks, and lets go; then again, twice, which does it. */
async function deletes(page: Page, name: string, asks: string, gone: () => Promise<void>, stays: () => Promise<void>): Promise<void> {
  await page.getByRole('button', { name, exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: asks, exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: asks, exact: true })).toHaveCount(0)
  await stays()
  await page.getByRole('button', { name, exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await gone()
}

test('a VPN group, saved address details and an AI provider each ask before they go', async () => {
  h = await launch()
  await go(h, 'sc://vpn')
  let page = await h.page('sc://vpn')
  await page.evaluate(async () => {
    const id = await window.scbInternal.invoke('vpn:add-group', 'Work')
    await window.scbInternal.invoke('vpn:add', 'socks5://127.0.0.1:1080#Office', id)
  })
  await page.reload()
  const group = page.getByRole('region', { name: 'Work' })
  await deletes(page, 'Delete group', 'Delete only the group?', () => expect(group).toHaveCount(0), () => expect(group).toBeVisible())
  // As it said, what was in the group is still there.
  await expect(page.getByRole('region', { name: 'Connections', exact: true }).getByText('Office')).toBeVisible()

  await go(h, 'sc://passwords')
  page = await h.page('sc://passwords')
  await page.evaluate(async () => {
    await window.scbInternal.invoke('passwords:create', 'a long master password')
    await window.scbInternal.invoke('autofill:save', { label: 'Home', fullName: 'Sam Lee', email: 'sam@example.com', phone: '', organization: '', address1: '12 Harbour St', address2: '', city: 'Sydney', region: 'NSW', postalCode: '2000', country: 'Australia' })
  })
  await page.reload()
  const details = page.getByText('12 Harbour St, Sydney, sam@example.com')
  await deletes(page, 'Delete details', 'Delete?', () => expect(details).toHaveCount(0), () => expect(details).toBeVisible())

  await go(h, 'sc://ai')
  page = await h.page('sc://ai')
  await page.evaluate(() => window.scbInternal.invoke('ai:save-provider', { id: null, name: 'Home server', protocol: 'openai', baseUrl: 'http://127.0.0.1:9/v1', models: [] }))
  await page.reload()
  const address = page.getByText('http://127.0.0.1:9/v1')
  await deletes(page, 'Remove Home server', 'Remove?', () => expect(address).toHaveCount(0), () => expect(address).toBeVisible())
})
