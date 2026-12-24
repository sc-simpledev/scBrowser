import { describe, expect, it } from 'vitest'
import { dropBlocks, htmlToText } from './webSearch'

describe('dropping script and style blocks', () => {
  it('removes each block and keeps the words around them', () => {
    expect(dropBlocks('a<script>x</script>b<STYLE x>y</style>c', ['script', 'style'])).toBe('a b c')
    expect(dropBlocks('a<scripts>b', ['script'])).toBe('a<scripts>b')
    expect(dropBlocks('a<nav>b<script>c</script>d</nav>e', ['nav', 'script'])).toBe('a e')
  })

  it('drops the rest of the page after an unclosed one, quickly', () => {
    const start = Date.now()
    const page = `<body><p>Kept</p>${'<script>'.repeat(40_000)}</body>`
    expect(htmlToText(page).text).toContain('Kept')
    expect(Date.now() - start).toBeLessThan(1000)
  })
})

describe('reading a page whatever it holds', () => {
  it('takes no longer over tags that never end than over any others', () => {
    const start = performance.now()
    for (const unit of ['<', '<header ', '<!--', '<li', '<br ', '<title', '<main ', '<article ']) htmlToText(`<p>Kept</p>${unit.repeat(100_000 / unit.length)}`)
    expect(performance.now() - start).toBeLessThan(1500)
  })

  it('cuts a Turkish page in the right places: İ in small letters is two characters', () => {
    expect(dropBlocks('İSTANBUL İZMİR <script>x</script>Merhaba dünya', ['script'])).toBe('İSTANBUL İZMİR  Merhaba dünya')
  })
})
