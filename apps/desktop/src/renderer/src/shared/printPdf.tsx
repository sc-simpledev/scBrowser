import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * Markdown as plain HTML to lay out as a PDF (1.1.7): headings, lists, tables, code and links, as
 * replies show them. react-markdown writes no raw HTML from the text and drops unsafe links, and
 * main prints it with scripts and the network off.
 */
export function markdownBody(markdown: string): string {
  return renderToStaticMarkup(<Markdown remarkPlugins={[remarkGfm]}>{markdown}</Markdown>)
}

/** A file that isn't Markdown, as a code block, with a fence longer than any run of backticks in it. */
export function fileMarkdown(name: string, text: string): string {
  if (/\.(md|markdown)$/i.test(name)) return text
  // A reduce, as spreading every run of backticks in a big file into Math.max can overflow the stack.
  const longest = (text.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 2)
  const fence = '`'.repeat(longest + 1)
  return `# ${name}\n\n${fence}\n${text}\n${fence}\n`
}
