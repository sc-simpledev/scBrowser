import { describe, expect, it } from 'vitest'
import { pictureSpot, qrCopyText, readQrText } from './qrRead'

describe('what a QR code says', () => {
  it('is a website only over http and https, with the real site named', () => {
    expect(readQrText(' https://example.com/table/42?menu=1 ')).toEqual({ kind: 'web', url: 'https://example.com/table/42?menu=1', host: 'example.com', notes: [] })
    expect(readQrText('HTTPS://EXAMPLE.COM/A')).toMatchObject({ url: 'https://example.com/A', host: 'example.com' })
    expect(readQrText('www.example.com/menu')).toMatchObject({ kind: 'web', url: 'https://www.example.com/menu' })
    expect(readQrText('http://192.168.1.1:8080/')).toMatchObject({ host: '192.168.1.1:8080', notes: ['insecure'] })
  })

  it('shows look-alikes for what they are', () => {
    // The first letter is Cyrillic.
    expect(readQrText('https://аpple.com/login')).toMatchObject({ host: 'xn--pple-43d.com', url: 'https://xn--pple-43d.com/login', notes: ['alphabet'] })
    expect(readQrText('https://bank.example@evil.example/')).toMatchObject({ host: 'evil.example', notes: ['sign-in'] })
    // Marks that turn text round, or hide in it.
    expect(readQrText('https://example.com/\u202egnp.exe\u200b')).toMatchObject({ url: 'https://example.com/gnp.exe' })
  })

  it('is only ever words for what mustn’t be opened', () => {
    for (const text of ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'sc://settings/', 'sc-stand-in://x/', 'view-source:https://example.com', 'chrome://settings', 'ms-msdt:/id', 'https://', 'https://exa mple.com/', 'Note: buy milk', 'example.com']) {
      expect(readQrText(text), text).toEqual({ kind: 'text', text })
    }
  })

  it('is a link for another app when it’s one people type', () => {
    expect(readQrText('mailto:a@example.com?subject=Hi there')).toEqual({ kind: 'app', scheme: 'mailto', url: 'mailto:a@example.com?subject=Hi%20there' })
    expect(readQrText('TEL:+441234567890')).toMatchObject({ kind: 'app', scheme: 'tel' })
    expect(readQrText('zoommtg://zoom.us/join?confno=1')).toMatchObject({ kind: 'app', scheme: 'zoommtg' })
  })

  it('can be a WiFi network, with what a backslash keeps', () => {
    expect(readQrText('WIFI:T:WPA;S:Caf\\;é 2;P:pass\\\\word\\;1;H:false;;')).toEqual({ kind: 'wifi', name: 'Caf;é 2', password: 'pass\\word;1' })
    expect(readQrText('WIFI:S:Open house;T:nopass;P:;;')).toEqual({ kind: 'wifi', name: 'Open house', password: null })
    expect(readQrText('WIFI:nonsense')).toEqual({ kind: 'text', text: 'WIFI:nonsense' })
  })

  it('is copied as it’s shown, and a network by its password', () => {
    expect(qrCopyText(readQrText('two\nlines')!)).toBe('two\nlines')
    expect(qrCopyText(readQrText('WIFI:S:a;P:secret;;')!)).toBe('secret')
    expect(qrCopyText(readQrText('WIFI:S:a;T:nopass;;')!)).toBeNull()
    expect(readQrText('\u0000 \n')).toBeNull()
  })
})

describe('the picture someone clicked', () => {
  const spot = { at: { x: 50, y: 60 }, screen: { x: 350, y: 160 }, box: { x: 0, y: 0, width: 200, height: 200 } }

  it('is taken only whole, and only if it could hold a code', () => {
    expect(pictureSpot(spot)).toEqual(spot)
    expect(pictureSpot({ ...spot, extra: 1 })).toEqual(spot)
    for (const bad of [null, 'x', {}, { ...spot, at: { x: '1', y: 2 } }, { ...spot, box: { ...spot.box, width: Infinity } }, { ...spot, box: { ...spot.box, x: 1e9 } }, { ...spot, box: { ...spot.box, height: 20 } }]) expect(pictureSpot(bad)).toBeNull()
  })
})
