import { describe, expect, it } from 'vitest'
import { terminalWebLinks, terminalWebLinksInCells, type TerminalCell } from './terminalLinks'

describe('web addresses in what a terminal prints (1.1.7)', () => {
  it('finds each address and leaves off the punctuation that ends a sentence', () => {
    expect(terminalWebLinks('Local: http://localhost:5173/, Network: https://10.0.0.2:5173/app?x=1.')).toEqual([
      { start: 7, end: 29, url: 'http://localhost:5173/' },
      { start: 40, end: 69, url: 'https://10.0.0.2:5173/app?x=1' }
    ])
  })

  it('keeps a bracket the address opened, and drops one that only closes the sentence', () => {
    expect(terminalWebLinks('see https://en.wikipedia.org/wiki/Rust_(language) now').map((link) => link.url)).toEqual(['https://en.wikipedia.org/wiki/Rust_(language)'])
    expect(terminalWebLinks('(docs at https://example.com/guide)').map((link) => link.url)).toEqual(['https://example.com/guide'])
  })

  it('takes only http and https', () => {
    expect(terminalWebLinks('file:///etc/passwd javascript:alert(1) ftp://x.example')).toEqual([])
  })
})

describe('web links placed by cell (1.1.7)', () => {
  const row = (text: string): TerminalCell[] => [...text].flatMap((char) => (/[\u3000-\u9fff]/.test(char) ? [{ chars: char, width: 2 }, { chars: '', width: 0 }] : [{ chars: char, width: 1 }]))

  it('puts a link after wide characters on its own cells', () => {
    expect(terminalWebLinksInCells([row('日本 https://a.example/x')])).toEqual([{ url: 'https://a.example/x', start: { x: 6, y: 1 }, end: { x: 24, y: 1 } }])
  })

  it('reads an address that wrapped onto the next row as one link', () => {
    expect(terminalWebLinksInCells([row('see https://exa'), row('mple.com/path ok')])).toEqual([{ url: 'https://example.com/path', start: { x: 5, y: 1 }, end: { x: 13, y: 2 } }])
  })

  it('ends a link on the second column of a wide last character', () => {
    expect(terminalWebLinksInCells([row('https://a.example/日')])).toEqual([{ url: 'https://a.example/日', start: { x: 1, y: 1 }, end: { x: 20, y: 1 } }])
  })
})
