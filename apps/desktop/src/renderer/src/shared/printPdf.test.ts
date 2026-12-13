import { describe, expect, it, vi } from 'vitest'
import { fileMarkdown, markdownBody } from './printPdf'

vi.mock('electron', () => ({}))
const { pdfFileName, printPage } = await import('../../../main/chatExport')

describe('saving a chat or an artifact as a PDF (1.1.7)', () => {
  it('turns Markdown into plain HTML, with no raw HTML or unsafe links from the text', () => {
    const body = markdownBody('# Plan\n\n- **one**\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>\n\n[x](javascript:alert(1)) [ok](https://example.com)')
    expect(body).toContain('<h1>Plan</h1>')
    expect(body).toContain('<strong>one</strong>')
    expect(body).toContain('<table>')
    expect(body).not.toContain('<script>')
    expect(body).not.toContain('javascript:')
    expect(body).toContain('href="https://example.com"')
  })

  it('puts a file that isn’t Markdown in a code block whose fence outlasts its backticks', () => {
    expect(fileMarkdown('notes.md', '# Hi')).toBe('# Hi')
    const code = fileMarkdown('build.sh', 'echo ```')
    expect(code).toBe('# build.sh\n\n````\necho ```\n````\n')
    expect(markdownBody(code)).toContain('<pre><code>echo ```')
  })

  it('fences a big file with hundreds of thousands of backtick runs without running out of stack', () => {
    const big = 'a`b'.repeat(300_000)
    expect(fileMarkdown('big.txt', big).startsWith('# big.txt\n\n```\n')).toBe(true)
  })

  it('lays the page out with scripts and the network off, and names the file safely', () => {
    const page = printPage('<p>Hi</p>', 'A <b>title</b>')
    expect(page).toContain(`content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"`)
    expect(page).toContain('<title>A &#60;b&#62;title&#60;/b&#62;</title>')
    expect(page).toContain('<body><p>Hi</p></body>')
    expect(pdfFileName('Plan: Q3/Q4 "draft"')).toBe('Plan Q3 Q4 draft.pdf')
    expect(pdfFileName('   ')).toBe('Chat.pdf')
  })
})
