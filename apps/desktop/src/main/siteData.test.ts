import { describe, expect, it } from 'vitest'
import { originsFor } from './siteData'

describe('the origins a forgotten site is cleared from', () => {
  it('covers the site with and without www, and any seen in history', () => {
    expect(originsFor('example.com', ['https://shop.example.com', 'http://example.com'])).toEqual(['https://example.com', 'http://example.com', 'https://www.example.com', 'http://www.example.com', 'https://shop.example.com'])
  })

  // "www." before an address made Electron throw, which stopped the whole forget part-way.
  it('has no www form for an IP address, and keeps the ports history saw', () => {
    expect(originsFor('192.168.1.1', ['http://192.168.1.1:8080'])).toEqual(['https://192.168.1.1', 'http://192.168.1.1', 'http://192.168.1.1:8080'])
    expect(originsFor('[::1]', [])).toEqual(['https://[::1]', 'http://[::1]'])
  })

  it('drops anything that is not an origin as written', () => {
    expect(originsFor('example.com', ['https://example.com/path', 'not a url'])).toEqual(['https://example.com', 'http://example.com', 'https://www.example.com', 'http://www.example.com'])
  })
})
