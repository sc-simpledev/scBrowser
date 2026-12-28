import { randomUUID } from 'node:crypto'
import { DEFAULT_READER_STYLE, READER_PAGE_URL, readingMinutes, type ReaderStyle } from '@scbrowser/shared'
import { themeValues } from '@scbrowser/ui/standalone'
import { pageShell } from './shell'

export interface ReaderArticle {
  title: string
  byline: string | null
  /** HTML from Readability. It comes from a website, so the page's CSP forbids scripts. */
  html: string
  url: string
  /** Which way it's written, and in which language, so Arabic or Hebrew isn't laid out from the left. */
  dir?: string | null
  lang?: string | null
}

const MAX_ARTICLES = 20
const articles = new Map<string, ReaderArticle>()

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function storeArticle(article: ReaderArticle): string {
  const id = randomUUID()
  if (articles.size >= MAX_ARTICLES) articles.delete(articles.keys().next().value!)
  articles.set(id, article)
  return `${READER_PAGE_URL}?${new URLSearchParams({ id, url: article.url })}`
}

export const READER_CSP =
  "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src data: 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

const css = `
body { display: block; line-height: 1.7; }
main { display: block; justify-items: normal; max-width: 680px; margin: 0 auto; padding: var(--sc-space-12) var(--sc-space-6); translate: none; }
main > h1:first-child { margin-bottom: var(--sc-space-3); }
h2, h3 { margin: 1.6em 0 0.5em; font-weight: var(--sc-weight-semibold); letter-spacing: -0.015em; line-height: 1.25; }
h2 { font-size: 1.35em; }
h3 { font-size: 1.15em; }
p { margin: 0 0 1em; }
.byline { margin-bottom: var(--sc-space-8); color: var(--sc-ink-2); font-size: var(--sc-text-sm); }
a { color: var(--sc-accent-ink); text-underline-offset: 0.13em; }
img, video { max-width: 100%; height: auto; border-radius: var(--sc-radius-control); }
figcaption { color: var(--sc-ink-2); font-size: 0.85em; }
pre { overflow-x: auto; padding: var(--sc-space-4); border-radius: var(--sc-radius-control); background: var(--sc-panel); font-size: 0.85em; }
blockquote { margin: 0 0 1em; padding: var(--sc-space-4) var(--sc-space-6); border-radius: var(--sc-radius-control); background: var(--sc-panel); }
blockquote > :last-child { margin-bottom: 0; }`

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Readability often keeps the article's own heading, which would say the title twice. */
export function withoutRepeatedTitle(html: string, title: string): string {
  const first = /<h[12][^>]*>([\s\S]*?)<\/h[12]>/i.exec(html.slice(0, 2000))
  if (!first || plain(first[1]!).toLowerCase() !== plain(title).toLowerCase()) return html
  return html.slice(0, first.index) + html.slice(first.index + first[0].length)
}

let style: ReaderStyle = DEFAULT_READER_STYLE

/** The person's reader settings, for pages drawn from now on. */
export function setReaderStyle(next: ReaderStyle): void {
  style = next
}

const SIZES: Record<ReaderStyle['size'], number> = { small: 16, medium: 18, large: 21, larger: 24 }
const WIDTHS: Record<ReaderStyle['width'], number> = { narrow: 580, medium: 680, wide: 840 }
const SERIF = "'Iowan Old Style', Charter, 'Source Serif 4', 'Source Serif Pro', Georgia, 'Times New Roman', serif"
/** Warm paper, with text dark enough to stay well past AA on it. Not a scStudios theme, so its colours live here. */
const SEPIA = '--sc-page: #f6efdf; --sc-ink: #3b2f22; --sc-ink-2: #6b5843; --sc-panel: #ede2c8; --sc-accent-ink: #8a5524;'

/** The reader's own CSS for a style, after the page's usual rules. */
export function readerStyleCss({ font, size, width, theme }: ReaderStyle): string {
  return [
    // Said three times over to win against the browser's own theme, which the page is given as it opens.
    theme !== 'auto' && `:root:root:root { ${themeValues(theme === 'dark' ? 'dark' : 'light')} ${theme === 'sepia' ? SEPIA : ''} }`,
    `body { font-size: ${SIZES[size]}px; }`,
    `main { max-width: ${WIDTHS[width]}px; }`,
    font === 'serif' ? `main { font-family: ${SERIF}; } main > h1:first-child, .byline { font-family: var(--sc-font-sans); }` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

export function readerPage(id: string | null): string | null {
  const article = id ? articles.get(id) : undefined
  if (!article) return null
  const host = URL.canParse(article.url) ? new URL(article.url).host.replace(/^www\./, '') : ''
  const about = [article.byline, host, `${readingMinutes(plain(article.html))} min read`].filter((part): part is string => !!part && part.trim().length > 0)
  const byline = `<div class="byline">${about.map(escapeHtml).join(' · ')}</div>`
  const written = `${article.dir === 'rtl' ? ' dir="rtl"' : ''}${article.lang ? ` lang="${escapeHtml(article.lang)}"` : ''}`
  return pageShell(escapeHtml(article.title), `${css}\n${readerStyleCss(style)}`, `<main${written}><h1>${escapeHtml(article.title)}</h1>${byline}${withoutRepeatedTitle(article.html, article.title)}</main>`)
}
