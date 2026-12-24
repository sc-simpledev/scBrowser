import { Copy, Download, Ellipsis, FolderPlus, MessageSquarePlus, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSlashSearch } from '../useSlashSearch'
import { Button, cx, IconButton, Input, Menu, MenuItem, MenuLabel, MenuSeparator, Textarea } from '@scbrowser/ui'
import { highlightsMarkdown, MAX_NOTE_CHARS, type Highlight, type ProjectSummary } from '@scbrowser/shared'
import { api } from '../api'
import { EmptyState, NoMatches } from '../EmptyState'
import { ON_HOVER, ROW, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { PageActions } from '../PageHeader'
import { RowButtons } from '../RowButtons'
import { SiteTile } from '../SiteTile'
import { siteLabel } from '../../shared/urls'

/** Some marked words, with their note under them once there is one. */
function MarkRow({ highlight, reload }: { highlight: Highlight; reload: () => void }) {
  const [note, setNote] = useState(highlight.note)
  const [noting, setNoting] = useState(!!highlight.note)
  // Closing the tab while typing never leaves the box, so the note is saved then too.
  useEffect(() => {
    if (note === highlight.note) return
    const save = () => void api().invoke('highlights:note', highlight.id, note)
    addEventListener('pagehide', save)
    return () => removeEventListener('pagehide', save)
  }, [note, highlight])
  return (
    // In under the page's name, past its tile.
    <li className="group relative ml-11 flex items-start gap-3 rounded-md px-2 py-2 hover:bg-panel focus-within:bg-panel">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <button type="button" title="Show it on the page" className="max-w-[68ch] text-left [overflow-wrap:anywhere] select-text" onClick={() => void api().invoke('highlights:open', highlight.id)}>
          {highlight.text}
        </button>
        {noting && (
          // Saved when the box loses focus, so typing doesn't write on every key.
          <Textarea
            aria-label="Note"
            rows={1}
            maxLength={MAX_NOTE_CHARS}
            placeholder="Your note"
            value={note}
            autoFocus={!highlight.note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              if (note !== highlight.note) void api().invoke('highlights:note', highlight.id, note).then(reload)
              if (!note) setNoting(false)
            }}
            className="field-sizing-content h-auto max-w-[68ch]"
          />
        )}
      </div>
      <div className={ON_HOVER}>
        {!noting && (
          <IconButton size="sm" label="Add a note" onClick={() => setNoting(true)}>
            <MessageSquarePlus size={16} />
          </IconButton>
        )}
        <IconButton size="sm" label="Remove highlight" onClick={() => void api().invoke('highlights:remove', highlight.id).then(reload)}>
          <X size={14} />
        </IconButton>
      </div>
    </li>
  )
}

/** One page's highlights out as Markdown: copied, saved, or added to a project as a file. */
function PageMenu({ marks, projects, onStatus }: { marks: Highlight[]; projects: ProjectSummary[]; onStatus: (text: string) => void }) {
  const title = marks[0]?.title || marks[0]?.url || 'Highlights'
  const markdown = () => highlightsMarkdown(marks)
  return (
    <Menu
      label={`More for ${title}`}
      align="end"
      width="w-60"
      trigger={(props) => (
        <IconButton {...props} size="sm" label="More for this page">
          <Ellipsis size={16} />
        </IconButton>
      )}
    >
      {(close) => (
        <>
          <MenuItem
            icon={<Copy size={16} />}
            label="Copy as Markdown"
            onClick={() => {
              close()
              void navigator.clipboard.writeText(markdown()).then(() => onStatus('Copied as Markdown'), () => onStatus("Couldn't copy"))
            }}
          />
          <MenuItem
            icon={<Download size={16} />}
            label="Save as Markdown…"
            onClick={() => {
              close()
              void api().invoke('highlights:export', marks.map((mark) => mark.id))
            }}
          />
          {projects.length > 0 && (
            <>
              <MenuSeparator />
              <MenuLabel>Add to project</MenuLabel>
              {projects.slice(0, 8).map((project) => (
                <MenuItem
                  key={project.id}
                  icon={<FolderPlus size={16} />}
                  label={project.name}
                  onClick={() => {
                    close()
                    const name = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 70) || 'Page'} highlights.md`
                    void api()
                      .invoke('projects:add-text', project.id, [{ name, content: markdown() }])
                      .then(({ skipped }) => onStatus(skipped.length > 0 ? `${project.name} is full: remove a file to add these` : `Added to ${project.name}`), () => onStatus("Couldn't add them"))
                  }}
                />
              ))}
            </>
          )}
        </>
      )}
    </Menu>
  )
}

/** Words marked on pages, by page, with notes and a way to write them up. */
export function HighlightsPage() {
  const searchBox = useRef<HTMLInputElement>(null)
  useSlashSearch(searchBox)
  const [highlights, setHighlights] = useState<Highlight[] | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const load = useCallback(() => void api().invoke('highlights:list').then(setHighlights), [])
  useEffect(() => void api().invoke('projects:list').then(setProjects, () => undefined), [])
  useEffect(() => {
    load()
    const refresh = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [load])
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return (highlights ?? []).filter((highlight) => !needle || `${highlight.text} ${highlight.note} ${highlight.title} ${highlight.url}`.toLowerCase().includes(needle))
  }, [highlights, query])
  if (!highlights) return null
  const pages = Map.groupBy(shown, (highlight) => highlight.url)
  const report = (ids: string[]) => void api().invoke('highlights:report', ids)

  if (highlights.length === 0) return <EmptyState>Select some words on a page, right-click and pick Highlight. They’ll be marked whenever you come back.</EmptyState>
  const ids = shown.map((highlight) => highlight.id)
  return (
    <>
      <PageActions>
        <Button variant="primary" disabled={shown.length === 0} onClick={() => report(ids)}>
          Write a report from {query ? 'these' : 'all'}
        </Button>
      </PageActions>
      <div className="flex flex-col gap-3">
        <Input ref={searchBox} aria-label="Search highlights" placeholder="Search highlights and notes" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={shown.length === 0} onClick={() => void api().invoke('highlights:to-notes', ids).then(setStatus)}>
            Add {query ? 'these' : 'all'} to new tab notes
          </Button>
          <Button
            size="sm"
            disabled={shown.length === 0}
            title="A weekly brief on what's new about the things you highlighted. Only their words go into the search."
            onClick={() =>
              void api()
                .invoke('highlights:brief', ids)
                .then(() => (location.href = 'sc://briefs/'))
                .catch((error: unknown) => setStatus(error instanceof Error ? error.message.replace(/^.*Error: /, '') : "Couldn't set up the brief"))
            }
          >
            Brief me on what's new about {query ? 'these' : 'them'}
          </Button>
          <Button size="sm" title={query ? 'Save these highlights and notes as a Markdown file' : 'Save all highlights and notes as a Markdown file'} disabled={shown.length === 0} onClick={() => void api().invoke('highlights:export', query ? ids : undefined)}>
            Export
          </Button>
          {status && (
            <span role="status" className="px-1 text-sm text-ink-2">
              {status}
            </span>
          )}
        </div>
        <p className="max-w-[68ch] text-sm text-ink-2">Only your highlighted words and notes go to the AI for a report, not the rest of the pages.</p>
      </div>
      {shown.length === 0 && <NoMatches />}
      {[...pages].map(([url, marks]) => {
        const name = marks[0]?.title || url
        return (
          <section key={url} aria-label={name} className="flex flex-col">
            <header className={ROW}>
              <SiteTile name={name} />
              <span className={ROW_TEXT}>
                <a href={url} className={cx(ROW_LINK, ROW_TITLE)}>
                  {name}
                </a>
                <span className={ROW_META}>{siteLabel(url)}</span>
              </span>
              <RowButtons>
                <Button size="sm" onClick={() => report(marks.map((mark) => mark.id))}>
                  Report from this page
                </Button>
                <PageMenu marks={marks} projects={projects} onStatus={setStatus} />
              </RowButtons>
            </header>
            <ul className="flex flex-col">
              {marks.map((highlight) => (
                <MarkRow key={highlight.id} highlight={highlight} reload={load} />
              ))}
            </ul>
          </section>
        )
      })}
    </>
  )
}
