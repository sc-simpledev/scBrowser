import { nativeTheme, type WebContents } from 'electron'

const WORLD = 1023
/** Bigger documents stay as Chromium shows them: drawing a tree of them would hang the tab. */
export const MAX_JSON_CHARS = 8_000_000
/** Of a long list or a big object, how many are drawn before asking for more. */
const CHILDREN_AT_ONCE = 200

/**
 * Pages that are JSON, shown as a tree that folds, with colours, Raw and Copy, as in Firefox. It
 * runs in an isolated world on the plain text Chromium already drew, and draws into a closed
 * shadow root, so the page can't reach it. Nothing is sent anywhere.
 */
const CSS = `
    :host { all: initial; display: block; }
    * { box-sizing: border-box; }
    /* scStudios' own values (scstudios.css), which a page's tab can't load, and four inks for what a value is. */
    .page { --bg: #ffffff; --bar: #f0f7f6; --text: #14201f; --muted: #56625f; --key: #6b3fc0; --string: #12693f; --number: #1f56b8; --literal: #9a4a08; --hover: #f0f7f6; --press: #d3e8e8; --on-press: #0d4548; --accent: #12656a;
      background: var(--bg); color: var(--text); min-height: 100vh; font: 14px/1.6 ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, monospace; }
    .page.dark { --bg: #101716; --bar: #1a2625; --text: #eef5f4; --muted: #a9b8b5; --key: #c4b5fd; --string: #7fdcb0; --number: #9cc5fb; --literal: #f2c55f; --hover: #1a2625; --press: #1f4547; --on-press: #cdeeee; --accent: #86d3d5; }
    .bar { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 4px; padding: 8px 16px; background: var(--bar); font-family: 'Familjen Grotesk', system-ui, sans-serif; font-size: 15px; }
    .title { font-weight: 600; margin-right: 8px; }
    .size { color: var(--muted); margin-right: auto; }
    button { height: 36px; padding: 0 12px; border: 0; border-radius: 0 12px 12px 12px; background: transparent; color: var(--text); font: inherit; cursor: pointer; }
    button:hover { background: var(--press); }
    button[aria-pressed="true"] { background: var(--press); color: var(--on-press); font-weight: 600; }
    button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
    .sep { width: 12px; }
    .tree { padding: 10px 16px 32px; }
    .raw { margin: 0; padding: 10px 16px 32px; white-space: pre-wrap; word-break: break-word; }
    details { padding-left: 16px; }
    details > summary { margin-left: -16px; list-style: none; cursor: pointer; border-radius: 0 4px 4px 4px; padding-left: 16px; position: relative; }
    details > summary::-webkit-details-marker { display: none; }
    details > summary::before { content: ''; position: absolute; left: 4px; top: 0.6em; border: 4px solid transparent; border-left: 5px solid var(--muted); border-right: 0; transition: transform 120ms ease; }
    details[open] > summary::before { transform: rotate(90deg); transform-origin: 2px 4px; }
    details > summary:hover { background: var(--hover); }
    .row { padding-left: 16px; border-radius: 0 4px 4px 4px; }
    .more { margin-left: 16px; color: var(--accent); }
    .row:hover { background: var(--hover); }
    .key { color: var(--key); }
    .string { color: var(--string); word-break: break-word; }
    .number { color: var(--number); }
    .literal { color: var(--literal); }
    .hint { color: var(--muted); }
    a { color: inherit; text-decoration: underline; text-decoration-color: var(--muted); text-underline-offset: 2px; }
`

const SCRIPT = String.raw`((dark) => {
  if (globalThis.__scJson) return 'shown'
  const type = (document.contentType || '').toLowerCase()
  if (!/^(application|text)\/([\w.+-]*\+)?json$/.test(type) && type !== 'application/json') return 'not json'
  const pre = document.body && document.body.querySelector(':scope > pre')
  if (!pre) return 'no text'
  const raw = pre.textContent || ''
  if (!raw.trim() || raw.length > ${MAX_JSON_CHARS}) return 'skipped'
  let data
  // A number JavaScript can't hold, such as a long id, stays as it was written rather than rounded.
  const asWritten = (key, value, { source }) => (typeof value === 'number' && String(value) !== source ? JSON.rawJSON(source) : value)
  try { data = JSON.parse(raw, asWritten) } catch { return 'invalid' }
  globalThis.__scJson = true

  const host = document.createElement('scterra-json')
  host.style.cssText = 'all: initial; display: block'
  const root = host.attachShadow({ mode: 'closed' })
  // Not a style element, which the page's own rules can refuse here too: GitHub's API says default-src 'none'.
  const style = new CSSStyleSheet()
  style.replaceSync(${JSON.stringify(CSS)})
  root.adoptedStyleSheets = [style]

  const page = document.createElement('div')
  page.className = dark ? 'page dark' : 'page'
  const scheme = matchMedia('(prefers-color-scheme: dark)')
  scheme.onchange = () => page.classList.toggle('dark', scheme.matches)
  const make = (tag, className, text) => {
    const element = document.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text
    return element
  }
  const bar = make('div', 'bar')
  bar.append(make('span', 'title', 'JSON'))
  const bytes = new Blob([raw]).size
  bar.append(make('span', 'size', bytes > 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : bytes > 1024 ? Math.round(bytes / 1024) + ' KB' : bytes + ' bytes'))
  const prettyButton = make('button', '', 'Tree')
  const rawButton = make('button', '', 'Raw')
  const expandButton = make('button', '', 'Expand all')
  const collapseButton = make('button', '', 'Collapse all')
  const copyButton = make('button', '', 'Copy')
  bar.append(prettyButton, rawButton, make('span', 'sep'), expandButton, collapseButton, make('span', 'sep'), copyButton)

  const tree = make('div', 'tree')
  const rawView = make('pre', 'raw', JSON.stringify(data, null, 2))
  const isLink = (text) => /^https?:\/\/\S+$/.test(text)
  const keyLabel = (key) => (typeof key === 'number' ? make('span', 'hint', key + ': ') : make('span', 'key', JSON.stringify(key) + ': '))
  const isValue = (item) => item === null || typeof item !== 'object' || JSON.isRawJSON(item)
  const value = (item) => {
    if (item === null) return make('span', 'literal', 'null')
    if (JSON.isRawJSON(item)) return make('span', 'number', item.rawJSON)
    if (typeof item === 'string') {
      const span = make('span', 'string')
      if (isLink(item)) {
        const link = make('a', '', JSON.stringify(item))
        link.href = item
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        span.append(link)
      } else span.textContent = JSON.stringify(item)
      return span
    }
    if (typeof item === 'number') return make('span', 'number', String(item))
    return make('span', 'literal', String(item))
  }
  const summaryText = (item) => (Array.isArray(item) ? '[' + item.length + (item.length === 1 ? ' item]' : ' items]') : '{' + Object.keys(item).length + (Object.keys(item).length === 1 ? ' key}' : ' keys}'))
  // Children are drawn when their fold first opens, and some at a time, so a big document stays quick.
  const node = (key, item, depth) => {
    if (isValue(item)) {
      const row = make('div', 'row')
      if (key !== null) row.append(keyLabel(key))
      row.append(value(item))
      return row
    }
    const fold = document.createElement('details')
    const summary = document.createElement('summary')
    if (key !== null) summary.append(keyLabel(key))
    summary.append(make('span', 'hint', summaryText(item)))
    fold.append(summary)
    const entries = Array.isArray(item) ? item.map((child, index) => [index, child]) : Object.entries(item)
    const drawFrom = (from) => {
      for (const [childKey, child] of entries.slice(from, from + ${CHILDREN_AT_ONCE})) fold.append(node(childKey, child, depth + 1))
      const left = entries.length - from - ${CHILDREN_AT_ONCE}
      if (left <= 0) return
      const more = make('button', 'more', 'Show ' + Math.min(left, ${CHILDREN_AT_ONCE}) + ' more of ' + left)
      more.onclick = () => {
        more.remove()
        drawFrom(from + ${CHILDREN_AT_ONCE})
      }
      fold.append(more)
    }
    let drawn = false
    const draw = () => {
      if (drawn) return
      drawn = true
      drawFrom(0)
    }
    fold.addEventListener('toggle', () => fold.open && draw())
    if (depth === 0 || (depth === 1 && entries.length <= 100)) {
      fold.open = true
      draw()
    }
    return fold
  }
  tree.append(node(null, data, 0))

  const show = (pretty) => {
    tree.hidden = !pretty
    rawView.hidden = pretty
    prettyButton.setAttribute('aria-pressed', String(pretty))
    rawButton.setAttribute('aria-pressed', String(!pretty))
    expandButton.disabled = collapseButton.disabled = !pretty
  }
  prettyButton.onclick = () => show(true)
  rawButton.onclick = () => show(false)
  expandButton.onclick = () => {
    // Opening draws the next level, which has folds of its own; a few rounds reach most documents.
    for (let round = 0; round < 12; round++) {
      const closed = tree.querySelectorAll('details:not([open])')
      if (closed.length === 0 || closed.length > 20000) break
      for (const fold of closed) fold.open = true
    }
  }
  collapseButton.onclick = () => {
    for (const fold of tree.querySelectorAll('details')) fold.open = false
    const top = tree.querySelector('details')
    if (top) top.open = true
  }
  copyButton.onclick = () => {
    const copied = () => {
      copyButton.textContent = 'Copied'
      setTimeout(() => (copyButton.textContent = 'Copy'), 1500)
    }
    // Plain http pages, such as a device's on the home network, have no clipboard of their own.
    if (navigator.clipboard) return navigator.clipboard.writeText(raw).then(copied, () => {})
    const box = document.createElement('textarea')
    box.value = raw
    page.append(box)
    box.select()
    if (document.execCommand('copy')) copied()
    box.remove()
  }
  page.append(bar, tree, rawView)
  root.append(page)
  show(true)
  for (const child of [...document.body.children]) child.style.display = 'none'
  document.body.style.margin = '0'
  document.body.append(host)
  return 'shown'
})`

/** Draws the viewer if the page is JSON, in the browser's own theme: on Linux a page can't tell it by itself (see preload/theme.ts). Resolves to what it did, for tests. */
export async function showJsonViewer(contents: WebContents): Promise<string> {
  const url = contents.getURL()
  if (!/^(https?|file):/i.test(url)) return 'not a web page'
  return String(await contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `${SCRIPT}(${nativeTheme.shouldUseDarkColors})` }]).catch(() => 'failed'))
}
