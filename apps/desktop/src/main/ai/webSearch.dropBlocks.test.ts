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
