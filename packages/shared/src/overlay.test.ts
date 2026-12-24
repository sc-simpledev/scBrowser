import { describe, expect, it } from 'vitest'
import { EMPTY_OVERLAY, LINK_PREVIEW, linkPreviewLayout, overlayBounds, overlayRegions, placeWorkspaceEditor, WORKSPACE_POPUP, workspacePopupHeight, type OverlayView } from './overlay'

const view = (patch: Partial<OverlayView>): OverlayView => ({ ...EMPTY_OVERLAY, permission: null, palette: null, tabSearch: null, appLink: null, extensionsPopup: null, extensionFrame: null, accent: 'teal', performance: false, toast: null, bookmarkEditor: null, auth: null, passwordPrompt: null, passwordSuggest: null, cleanup: null, workspaceEditor: null, linkPreview: null, siteControls: null, downloads: null, ...patch })

describe('overlayRegions', () => {
  it('keeps a tooltip to its own bubble, as the overlay blocks clicks wherever it covers', () => {
    const anchor = { x: 100, y: 6, width: 32, height: 32 }
    const [region] = overlayRegions(view({ tooltip: { anchor, label: 'Back' } }))
    expect(region!.y).toBeGreaterThanOrEqual(anchor.y + anchor.height)
    expect(region!.height).toBeLessThanOrEqual(28)
    expect(region!.width).toBeLessThan(80)
  })
})

describe('link preview layout', () => {
  it('centres the card in the page, with the page under its header', () => {
    const page = { x: 240, y: 80, width: 1200, height: 800 }
    const { card, view } = linkPreviewLayout(page)
    expect(card.x - page.x).toBe(page.x + page.width - (card.x + card.width))
    expect(card.width).toBeLessThanOrEqual(LINK_PREVIEW.maxWidth)
    expect(view.y).toBe(card.y + LINK_PREVIEW.header)
    expect(view.height).toBe(card.height - LINK_PREVIEW.header)
  })

  it('keeps a small margin in a narrow page', () => {
    const { card } = linkPreviewLayout({ x: 0, y: 0, width: 500, height: 600 })
    expect(card.x).toBe(12)
    expect(card.width).toBe(476)
  })

  it('makes the whole page take clicks, so clicking beside it closes it', () => {
    const backdrop = { x: 240, y: 80, width: 1200, height: 800 }
    expect(overlayRegions(view({ linkPreview: { backdrop, card: backdrop, title: '', url: 'https://a.com', loading: false } }))).toContainEqual(backdrop)
  })
})

describe('overlayBounds', () => {
  const tooltip = { anchor: { x: 10, y: 5, width: 100, height: 30 }, label: 'Tab' }
  const toast = { text: 'Saved', x: 900, y: 600 }
  it('never stretches over the tabs and page to hold two popups far apart', () => {
    const both = overlayBounds({ ...EMPTY_OVERLAY, tooltip, toast } as unknown as OverlayView)!
    expect(both.x).toBeGreaterThan(800)
    expect(both.width).toBeLessThan(500)
  })
  it('is empty with nothing to show', () => {
    expect(overlayBounds(EMPTY_OVERLAY as unknown as OverlayView)).toBeNull()
  })
})

describe('the downloads panel', () => {
  it('blocks clicks only where it is drawn, as tall as its rows', async () => {
    const { DOWNLOADS_POPUP, downloadsPopupHeight, OVERLAY_MARGIN } = await import('./overlay')
    const item = { id: 'a', url: 'https://x/', filename: 'a.zip', path: '/a.zip', receivedBytes: 1, totalBytes: 2, state: 'progressing' as const, startedAt: 1 }
    const empty = downloadsPopupHeight({ items: [] })
    const one = downloadsPopupHeight({ items: [item] })
    const many = downloadsPopupHeight({ items: Array.from({ length: 9 }, (_, i) => ({ ...item, id: String(i) })) })
    expect(one).toBe(DOWNLOADS_POPUP.header + DOWNLOADS_POPUP.footer + DOWNLOADS_POPUP.row + 8)
    expect(many).toBe(DOWNLOADS_POPUP.header + DOWNLOADS_POPUP.footer + DOWNLOADS_POPUP.maxRows * DOWNLOADS_POPUP.row + 8)
    expect(empty).toBeGreaterThan(DOWNLOADS_POPUP.header + DOWNLOADS_POPUP.footer)
    const [region] = overlayRegions(view({ downloads: { items: [item], x: 900, y: 48 } }))
    expect(region).toMatchObject({ x: 900 - OVERLAY_MARGIN, y: 48 - OVERLAY_MARGIN, width: DOWNLOADS_POPUP.width + OVERLAY_MARGIN * 2, height: one + OVERLAY_MARGIN * 2 })
  })
})

describe('Pause all and Resume all (1.1.7)', () => {
  it('acts on every download going, or paused, beyond the five the panel shows', async () => {
    const { downloadsForAll } = await import('./overlay')
    const item = (id: string, state: 'progressing' | 'paused' | 'completed') => ({ id, url: 'https://x/', filename: `${id}.zip`, path: `/${id}.zip`, receivedBytes: 1, totalBytes: 2, state, startedAt: Number(id) })
    const all = [...Array.from({ length: 7 }, (_, i) => item(String(i), 'progressing')), item('8', 'paused'), item('9', 'completed')]
    expect(downloadsForAll(all, 'pause').map((download) => download.id)).toEqual(['0', '1', '2', '3', '4', '5', '6'])
    expect(downloadsForAll(all, 'resume').map((download) => download.id)).toEqual(['8'])
  })
})

describe('the workspace box', () => {
  const editor = { id: null, name: '', focus: false, schedule: null, hours: false, vpn: false, vpnAvailable: false, vpnInstalled: true, canRemove: false, x: 100, edge: 700, above: true }
  const room = { width: 1200, height: 800 }

  it('is only as tall as what it shows', () => {
    expect(workspacePopupHeight({ hours: true, vpnInstalled: true }) - workspacePopupHeight({ hours: false, vpnInstalled: true })).toBe(WORKSPACE_POPUP.hours)
    expect(workspacePopupHeight({ hours: false, vpnInstalled: false })).toBe(WORKSPACE_POPUP.base)
  })

  it('grows away from the button it opened from', () => {
    const foot = (hours: boolean) => {
      const placed = placeWorkspaceEditor({ ...editor, hours }, room)
      return placed.y + workspacePopupHeight(placed)
    }
    expect(foot(false)).toBe(700)
    expect(foot(true)).toBe(700)
    expect(placeWorkspaceEditor({ ...editor, above: false, edge: 40 }, room).y).toBe(40)
    expect(placeWorkspaceEditor({ ...editor, above: false, edge: 40, hours: true }, room).y).toBe(40)
  })

  it('stays inside a window too short or narrow for its place', () => {
    const placed = placeWorkspaceEditor({ ...editor, x: 1190, edge: 200, hours: true }, { width: 1200, height: 420 })
    expect(placed.y).toBe(8)
    expect(placed.x).toBe(1200 - WORKSPACE_POPUP.width - 8)
  })
})
