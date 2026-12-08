/** Splitting a file's changes into separate pieces, each of which can be kept or put back on its own. */

export interface DiffRange {
  /** Lines `beforeStart` up to `beforeEnd` were replaced by lines `afterStart` up to `afterEnd`. */
  beforeStart: number
  beforeEnd: number
  afterStart: number
  afterEnd: number
}

/** Above this many comparisons, a line-by-line match costs too much and the changed part is one piece. */
const MAX_CELLS = 4_000_000
const CONTEXT = 3

export function diffRanges(before: string[], after: string[]): DiffRange[] {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let endA = before.length
  let endB = after.length
  while (endA > start && endB > start && before[endA - 1] === after[endB - 1]) {
    endA--
    endB--
  }
  if (start === endA && start === endB) return []
  const n = endA - start
  const m = endB - start
  if (n === 0 || m === 0 || n * m > MAX_CELLS) return [{ beforeStart: start, beforeEnd: endA, afterStart: start, afterEnd: endB }]

  // Longest common subsequence, built from the end so it can be walked forwards.
  const width = m + 1
  const table = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = before[start + i] === after[start + j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!)
    }
  }
  const ranges: DiffRange[] = []
  let open: DiffRange | null = null
  let i = 0
  let j = 0
  const close = () => {
    if (open) ranges.push(open)
    open = null
  }
  while (i < n || j < m) {
    if (i < n && j < m && before[start + i] === after[start + j]) {
      close()
      i++
      j++
      continue
    }
    open ??= { beforeStart: start + i, beforeEnd: start + i, afterStart: start + j, afterEnd: start + j }
    if (j < m && (i === n || table[i * width + j + 1]! >= table[(i + 1) * width + j]!)) open.afterEnd = start + ++j
    else open.beforeEnd = start + ++i
  }
  close()
  return ranges
}

/** A short stable name for a change: where it is and exactly what it does. */
function fingerprint(range: DiffRange, removed: string[], added: string[]): string {
  let hash = 5381
  for (const char of `${range.beforeStart}\0${removed.join('\n')}\0${added.join('\n')}`) hash = ((hash << 5) + hash + char.charCodeAt(0)) >>> 0
  return `${range.beforeStart}-${hash.toString(36)}`
}

export interface FileHunk {
  id: string
  line: number
  rows: string[]
  range: DiffRange
}

export function fileHunks(beforeText: string, afterText: string): FileHunk[] {
  const before = beforeText.split('\n')
  const after = afterText.split('\n')
  // A file ending in a newline splits into an empty piece after it, which isn't a line to show around a change.
  const lines = before.length - (beforeText.endsWith('\n') ? 1 : 0)
  return diffRanges(before, after).map((range) => {
    const removed = before.slice(range.beforeStart, range.beforeEnd)
    const added = after.slice(range.afterStart, range.afterEnd)
    const lead = before.slice(Math.max(0, range.beforeStart - CONTEXT), range.beforeStart)
    const tail = before.slice(range.beforeEnd, Math.max(range.beforeEnd, Math.min(range.beforeEnd + CONTEXT, lines)))
    return {
      id: fingerprint(range, removed, added),
      line: range.afterStart + 1,
      range,
      rows: [...lead.map((line) => `  ${line}`), ...removed.map((line) => `- ${line}`), ...added.map((line) => `+ ${line}`), ...tail.map((line) => `  ${line}`)]
    }
  })
}

/** The "before" text with one change kept, so it no longer counts as a change. */
export function acceptHunk(beforeText: string, afterText: string, range: DiffRange): string {
  const before = beforeText.split('\n')
  const after = afterText.split('\n')
  return [...before.slice(0, range.beforeStart), ...after.slice(range.afterStart, range.afterEnd), ...before.slice(range.beforeEnd)].join('\n')
}

/** The "after" text with one change put back as it was. */
export function rejectHunk(beforeText: string, afterText: string, range: DiffRange): string {
  const before = beforeText.split('\n')
  const after = afterText.split('\n')
  return [...after.slice(0, range.afterStart), ...before.slice(range.beforeStart, range.beforeEnd), ...after.slice(range.afterEnd)].join('\n')
}

/** Marks a last line with no newline after it, so gaining or losing that newline counts as a change. */
const NO_EOL = '\u0000no-eol'

function patchLines(text: string | null): string[] {
  if (!text) return []
  const ends = text.endsWith('\n')
  const lines = (ends ? text.slice(0, -1) : text).split('\n')
  if (!ends) lines[lines.length - 1] += NO_EOL
  return lines
}

const patchRow = (sign: string, line: string) => (line.endsWith(NO_EOL) ? `${sign}${line.slice(0, -NO_EOL.length)}\n\\ No newline at end of file` : `${sign}${line}`)
const patchSpan = (start: number, count: number) => (count === 0 ? `${start},0` : `${start + 1},${count}`)

/**
 * One file's change as `git diff` writes it, for `git apply` elsewhere: `before` null for a file
 * that was made, `after` null for one that was deleted. Changes closer than twice the context
 * share a hunk. Empty when nothing differs.
 */
export function unifiedPatch(path: string, beforeText: string | null, afterText: string | null, context = CONTEXT): string {
  const before = patchLines(beforeText)
  const after = patchLines(afterText)
  const ranges = diffRanges(before, after)
  if (ranges.length === 0 && (beforeText === null) === (afterText === null)) return ''
  const head = [`diff --git a/${path} b/${path}`]
  if (beforeText === null) head.push('new file mode 100644')
  if (afterText === null) head.push('deleted file mode 100644')
  head.push(beforeText === null ? '--- /dev/null' : `--- a/${path}`, afterText === null ? '+++ /dev/null' : `+++ b/${path}`)
  const hunks: string[] = []
  for (let first = 0; first < ranges.length; ) {
    let last = first
    while (last + 1 < ranges.length && ranges[last + 1]!.beforeStart - ranges[last]!.beforeEnd <= context * 2) last++
    const startA = Math.max(0, ranges[first]!.beforeStart - context)
    const endA = Math.min(before.length, ranges[last]!.beforeEnd + context)
    const startB = ranges[first]!.afterStart - (ranges[first]!.beforeStart - startA)
    const endB = ranges[last]!.afterEnd + (endA - ranges[last]!.beforeEnd)
    const rows = [`@@ -${patchSpan(startA, endA - startA)} +${patchSpan(startB, endB - startB)} @@`]
    let at = startA
    for (const range of ranges.slice(first, last + 1)) {
      rows.push(...before.slice(at, range.beforeStart).map((line) => patchRow(' ', line)))
      rows.push(...before.slice(range.beforeStart, range.beforeEnd).map((line) => patchRow('-', line)))
      rows.push(...after.slice(range.afterStart, range.afterEnd).map((line) => patchRow('+', line)))
      at = range.beforeEnd
    }
    rows.push(...before.slice(at, endA).map((line) => patchRow(' ', line)))
    hunks.push(rows.join('\n'))
    first = last + 1
  }
  return `${[...head, ...hunks].join('\n')}\n`
}

/** A file whose bytes can't be shown as lines, as `git diff` names it without `--binary`. */
export const binaryPatch = (path: string) => `diff --git a/${path} b/${path}\nBinary files a/${path} and b/${path} differ\n`
