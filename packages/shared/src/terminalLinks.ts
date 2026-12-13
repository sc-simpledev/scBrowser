/** A file and line a terminal printed, such as `src/app.ts:12:5` or `src/app.ts(12,5)`, where it sits on its line. */
export interface TerminalFileRef {
  /** Where it starts and ends on the line, in characters, end not included. */
  start: number
  end: number
  /** Relative to the project folder, with forward slashes. */
  path: string
  line: number
}

// A path with a dot-extension, then :line[:column] or (line,column), as compilers, linters and test runners print them.
const FILE_LINE = /(?<![\w./\\-])((?:[A-Za-z]:)?[\w.@+\\/-]*[\w@+-]\.[A-Za-z][A-Za-z0-9]{0,9})(?::(\d{1,7})(?::\d{1,7})?|\((\d{1,7}),\d{1,7}\))/g

/**
 * The project files a line of terminal output points at, with their line numbers. Paths outside the
 * project (absolute elsewhere, or climbing out with `..`) and addresses (`http://…:8080`) are left out.
 */
export function terminalFileRefs(text: string, folder: string): TerminalFileRef[] {
  const root = folder.replace(/\\/g, '/').replace(/\/+$/, '')
  const refs: TerminalFileRef[] = []
  // Anything inside a web address is part of the address, not a file.
  const addresses = [...text.matchAll(/\b[a-z][\w+.-]*:\/\/\S+/gi)].map((found) => [found.index, found.index + found[0].length] as const)
  for (const match of text.matchAll(FILE_LINE)) {
    const raw = match[1]!
    const line = Number(match[2] ?? match[3])
    if (!line || addresses.some(([from, to]) => match.index < to && match.index + match[0].length > from)) continue
    let path = raw.replace(/\\/g, '/')
    const absolute = path.startsWith('/') || /^[A-Za-z]:\//.test(path)
    if (absolute) {
      if (!root || !(path.toLowerCase().startsWith(`${root.toLowerCase()}/`))) continue
      path = path.slice(root.length + 1)
    }
    path = path.replace(/^(\.\/)+/, '')
    if (!path || path.split('/').includes('..')) continue
    refs.push({ start: match.index, end: match.index + match[0].length, path, line })
  }
  return refs
}

/** A web address a terminal printed, by its place in the line (1.1.7). */
export interface TerminalWebLink {
  start: number
  end: number
  url: string
}

/**
 * The http and https addresses in a printed line, for Ctrl+click to open in a tab. Punctuation
 * that ends a sentence is left off, and a closing bracket only stays when the address opened one.
 */
export function terminalWebLinks(text: string): TerminalWebLink[] {
  const found: TerminalWebLink[] = []
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/g)) {
    let url = match[0]
    for (;;) {
      const last = url.at(-1) ?? ''
      if (/[.,;:!?]/.test(last)) url = url.slice(0, -1)
      else if (last === ')' && (url.match(/\(/g) ?? []).length < (url.match(/\)/g) ?? []).length) url = url.slice(0, -1)
      else if ((last === ']' || last === '}') && !url.includes(last === ']' ? '[' : '{')) url = url.slice(0, -1)
      else break
    }
    try {
      new URL(url)
    } catch {
      continue
    }
    found.push({ start: match.index, end: match.index + url.length, url })
  }
  return found
}

/** One cell of a terminal row: what it shows, and its columns (2 for a wide character, 0 for a wide character's second half). */
export interface TerminalCell {
  chars: string
  width: number
}

/** A web address by the cells it covers, counted from 1 as xterm counts them; `end` is its last cell, and `y` is the row within the wrapped line. */
export interface TerminalCellLink {
  url: string
  start: { x: number; y: number }
  end: { x: number; y: number }
}

/**
 * The web addresses in one printed line that may have wrapped onto several rows, placed by cell
 * (1.1.7): a wide character such as 日 or an emoji takes two columns for one letter, so a link after
 * one is placed by its cells, and a long address that wrapped is one link across its rows.
 */
export function terminalWebLinksInCells(rows: readonly (readonly TerminalCell[])[]): TerminalCellLink[] {
  let text = ''
  const at: { x: number; last: number; y: number }[] = []
  rows.forEach((row, y) =>
    row.forEach((cell, x) => {
      if (cell.width === 0) return
      const chars = cell.chars || ' '
      for (let unit = 0; unit < chars.length; unit++) at.push({ x: x + 1, last: x + Math.max(1, cell.width), y: y + 1 })
      text += chars
    })
  )
  return terminalWebLinks(text).map((link) => {
    const first = at[link.start]!
    const last = at[link.end - 1]!
    return { url: link.url, start: { x: first.x, y: first.y }, end: { x: last.last, y: last.y } }
  })
}
