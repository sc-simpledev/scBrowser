import { ArrowLeft, ArrowUp, FileText, FolderClosed, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button, cx, Icon, IconButton, Input, Select, Textarea } from '@scbrowser/ui'
import { calendarDaysBetween, knowledgeChars, projectStyle, REPLY_STYLES, MAX_PROJECT_INSTRUCTIONS, MAX_PROJECT_KNOWLEDGE_CHARS, type ChatSummary, type Project, type ProjectSummary } from '@scbrowser/shared'
import { api } from '../api'
import { ConfirmButton } from '../ConfirmButton'
import { EmptyState, NoMatches } from '../EmptyState'
import { IconTile } from '../IconTile'
import { CARD_ROW, LIST, ROW, ROW_END, ROW_LINK, ROW_META, ROW_TEXT, ROW_TITLE } from '../lists'
import { PageHeader } from '../PageHeader'
import { BOX, BOX_FOOT, BOX_TEXT } from '../../shared/chatLook'
import { isComposing } from '../../shared/composing'
import { ModelPicker } from './AssistantParts'

/** The model's button, the size and look of the Select under it. */
const PICK = 'sc-input flex! w-44! min-w-0 items-center justify-between gap-2 text-left transition-colors hover:bg-hover'

const ago = (time: number) => {
  const days = calendarDaysBetween(time, Date.now())
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 30 ? `${days} days ago` : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
const size = (chars: number) => (chars < 1000 ? plural(chars, 'character') : `${Math.round(chars / 1000)}K characters`)
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** The name and a line about it, for a project not made yet. */
function NewProject({ onMade, onCancel }: { onMade: (project: Project) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  return (
    <form
      aria-label="New project"
      className="sc-panel flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void api()
          .invoke('projects:create', name)
          .then((made) => (description.trim() ? api().invoke('projects:update', made.id, { description }) : made))
          .then(onMade)
      }}
    >
      <Input autoFocus aria-label="Project name" placeholder="Name it, like Kitchen renovation or Biology exam" value={name} onChange={(e) => setName(e.target.value)} />
      <Input aria-label="What it's for" placeholder="What it’s for (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          Create project
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function ProjectList({ projects, chats, onOpen, onChanged }: { projects: ProjectSummary[]; chats: ChatSummary[]; onOpen: (id: string) => void; onChanged: () => void }) {
  const [making, setMaking] = useState(false)
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = projects.filter((project) => words.every((word) => `${project.name} ${project.description}`.toLowerCase().includes(word)))
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Projects"
        actions={
          // With none yet, the empty page below has the button.
          !making &&
          projects.length > 0 && (
            <Button variant="primary" onClick={() => setMaking(true)}>
              <Icon name="plus" size={14} />
              New project
            </Button>
          )
        }
      />
      {making && (
        <NewProject
          onCancel={() => setMaking(false)}
          onMade={(project) => {
            setMaking(false)
            onChanged()
            onOpen(project.id)
          }}
        />
      )}
      {projects.length > 6 && <Input type="search" aria-label="Search projects" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {projects.length === 0 && !making ? (
        <EmptyState
          action={
            <Button variant="primary" onClick={() => setMaking(true)}>
              <Icon name="plus" size={14} />
              New project
            </Button>
          }
        >
          Give a trip, a course or a piece of work its own instructions and files, and every chat in it starts from them.
        </EmptyState>
      ) : shown.length === 0 && words.length > 0 ? (
        <NoMatches />
      ) : (
        <ul aria-label="Projects" className={cx(LIST, '-mx-2')}>
          {shown.map((project) => {
            const count = chats.filter((chat) => chat.project === project.id).length
            return (
              <li key={project.id} className={ROW}>
                <IconTile>
                  <FolderClosed size={18} />
                </IconTile>
                <span className={ROW_TEXT}>
                  <button type="button" onClick={() => onOpen(project.id)} className={cx(ROW_TITLE, ROW_LINK, 'max-w-full text-left')}>
                    {project.name}
                  </button>
                  <span className={ROW_META}>
                    {project.description && `${project.description} · `}
                    {plural(count, 'chat')} · {plural(project.files, 'file')}
                  </span>
                </span>
                <span className={ROW_END}>{ago(project.updatedAt)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** One project: start a chat in it, its chats, and on the side its instructions and files. */
function ProjectPage({ id, chats, onBack, onStartChat, onChanged }: { id: string; chats: ChatSummary[]; onBack: () => void; onStartChat: (project: string, text: string) => void; onChanged: () => void }) {
  const [project, setProject] = useState<Project | null>(null)
  const [draft, setDraft] = useState('')
  const [instructions, setInstructions] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const [gone, setGone] = useState(false)
  const load = useCallback(() => void api().invoke('projects:get', id).then((found) => (setProject(found), setGone(!found))), [id])
  useEffect(load, [load])
  // Deleted in another tab, or an old address kept as a bookmark.
  if (gone)
    return (
      <div className="flex flex-col items-start gap-4">
        <p>This project isn’t here any more. It may have been deleted; its chats are kept.</p>
        <Button onClick={onBack}>All projects</Button>
      </div>
    )
  if (!project) return null
  const save = (patch: Partial<Pick<Project, 'name' | 'description' | 'instructions' | 'model' | 'style'>>) =>
    void api()
      .invoke('projects:update', project.id, patch)
      .then((next) => {
        setProject(next)
        onChanged()
      })
  const inProject = chats.filter((chat) => chat.project === project.id)
  const used = knowledgeChars(project)
  const start = () => draft.trim() && onStartChat(project.id, draft.trim())
  /** Files dropped anywhere on the page join the project's files, read here as text. */
  const drop = async (files: FileList) => {
    const read = await Promise.all([...files].slice(0, 20).map(async (file) => ({ name: file.name, content: file.size > MAX_PROJECT_KNOWLEDGE_CHARS * 2 ? '\0' : await file.text().catch(() => '\0') })))
    const { project: next, skipped } = await api().invoke('projects:add-text', project.id, read)
    setProject(next)
    onChanged()
    setNote(skipped.length ? `Left out ${skipped.join(', ')}: only text files fit, up to ${size(MAX_PROJECT_KNOWLEDGE_CHARS)} in all.` : `Added ${read.length === 1 ? read[0]!.name : `${read.length} files`}.`)
  }

  return (
    <div
      className="relative flex flex-col gap-6"
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return
        e.preventDefault()
        setDropping(false)
        void drop(e.dataTransfer.files)
      }}
    >
      {dropping && (
        <div aria-hidden className="pointer-events-none absolute -inset-3 z-10 grid place-items-center rounded-lg bg-accent-soft text-lg font-semibold text-on-accent-soft">
          Drop text files to add them to {project.name}
        </div>
      )}
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2.5 self-start">
        <ArrowLeft aria-hidden size={16} />
        All projects
      </Button>
      <header className="-mt-3 flex flex-col gap-1">
        <h1 className="sr-only">{project.name}</h1>
        <input
          // Keyed on its own value, not the project's time, so saving another field doesn't remount this one mid-edit.
          key={`name-${project.name}`}
          aria-label="Project name"
          defaultValue={project.name}
          maxLength={80}
          onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== project.name && save({ name: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && !isComposing(e) && e.currentTarget.blur()}
          className="-mx-2 h-12 rounded-md bg-transparent px-2 text-display text-ellipsis font-semibold tracking-[-0.03em] hover:bg-panel"
        />
        <input
          key={`description-${project.description}`}
          aria-label="What it's for"
          defaultValue={project.description}
          placeholder="Add a line about what it’s for"
          maxLength={300}
          onBlur={(e) => e.target.value !== project.description && save({ description: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && !isComposing(e) && e.currentTarget.blur()}
          className="-mx-2 h-9 rounded-md bg-transparent px-2 text-ink-2 text-ellipsis hover:bg-panel"
        />
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)_20rem] items-start gap-8 max-[1000px]:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-8">
          <div className={BOX}>
            <textarea
              aria-label={`Start a chat in ${project.name}`}
              rows={2}
              value={draft}
              placeholder={`Start a chat in ${project.name}`}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !isComposing(e)) {
                  e.preventDefault()
                  start()
                }
              }}
              className={cx(BOX_TEXT, 'min-h-15')}
            />
            <div className={BOX_FOOT}>
              <span className="min-w-0 flex-1 px-2 text-sm text-ink-2">
                {project.instructions.trim() || project.files.length ? `Uses the project’s ${[project.instructions.trim() && 'instructions', project.files.length && plural(project.files.length, 'file')].filter(Boolean).join(' and ')}` : 'Every chat here uses the project’s instructions and files'}
              </span>
              <IconButton label="Start chat" variant="primary" disabled={!draft.trim()} onClick={start}>
                <ArrowUp size={18} />
              </IconButton>
            </div>
          </div>
          <section aria-label="Chats in this project" className="flex flex-col gap-2">
            <h2 className="text-lg! leading-[1.3]!">Chats in this project</h2>
            {inProject.length === 0 ? (
              <p className="text-ink-2">Ask something above to start one, or move a chat here from its menu in the sidebar.</p>
            ) : (
              <ul className={cx(LIST, '-mx-2')}>
                {inProject.map((chat) => (
                  <li key={chat.id} className={cx(ROW, 'min-h-11!')}>
                    <span className="min-w-0 flex-1 truncate">
                      <a href={`sc://assistant/?chat=${encodeURIComponent(chat.id)}`} className={ROW_LINK}>
                        {chat.title}
                      </a>
                    </span>
                    <span className={ROW_END}>{ago(chat.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <aside aria-label="Project knowledge" className="sc-panel flex flex-col gap-8 px-5! py-5!">
          <section aria-label="Instructions" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg! leading-[1.3]!">Instructions</h2>
              {instructions === null && (
                <Button size="sm" onClick={() => setInstructions(project.instructions)}>
                  {project.instructions ? 'Edit' : 'Add'}
                </Button>
              )}
            </div>
            {instructions !== null ? (
              <>
                <Textarea
                  autoFocus
                  aria-label="Project instructions"
                  rows={6}
                  maxLength={MAX_PROJECT_INSTRUCTIONS}
                  placeholder="How chats here should answer: who it's for, the tone, what to keep in mind."
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      save({ instructions })
                      setInstructions(null)
                    }}
                  >
                    Save
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setInstructions(null)}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : (
              <p className={cx('line-clamp-6 whitespace-pre-wrap', !project.instructions && 'text-ink-2')}>{project.instructions || 'Tell every chat here how to answer: who it’s for, the tone, what to keep in mind.'}</p>
            )}
          </section>
          <section aria-label="Model and style" className="flex flex-col gap-2">
            <h2 className="text-lg! leading-[1.3]!">Model and style</h2>
            <div className="flex min-h-11 items-center justify-between gap-3">
              <span className="shrink-0">Model</span>
              <ModelPicker model={project.model?.model ?? 'Your usual'} onChanged={() => undefined} project={{ name: project.name, model: project.model, onPick: (model) => save({ model }) }} button={PICK} />
            </div>
            <div className="flex min-h-11 items-center justify-between gap-3">
              <span className="shrink-0">Reply style</span>
              <Select aria-label={`Reply style in ${project.name}`} className="w-44" value={project.style ?? ''} onChange={(e) => save({ style: projectStyle(e.target.value) })}>
                <option value="">Your usual</option>
                {REPLY_STYLES.map((style) => (
                  <option key={style.id} value={style.id}>
                    {style.name}
                  </option>
                ))}
              </Select>
            </div>
          </section>
          <section aria-label="Files" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg! leading-[1.3]!">Files</h2>
              <Button
                size="sm"
                onClick={() =>
                  void api()
                    .invoke('projects:add-files', project.id)
                    .then(({ project: next, skipped }) => {
                      setProject(next)
                      onChanged()
                      setNote(skipped.length ? `Left out ${skipped.join(', ')}: only text files fit, up to ${size(MAX_PROJECT_KNOWLEDGE_CHARS)} in all.` : null)
                    })
                }
              >
                Add
              </Button>
            </div>
            {project.files.length === 0 ? (
              <p className="text-ink-2">Text the model reads with every message: notes, a brief, a style guide. Add them here or drop them on this page. They stay on this computer until a chat sends them.</p>
            ) : (
              <ul className="-mx-2 flex flex-col">
                {project.files.map((file) => (
                  <li key={file.name} className={cx(CARD_ROW, 'mx-0! min-h-10!')}>
                    <FileText aria-hidden size={16} className="shrink-0 text-ink-nav" />
                    <span className="min-w-0 flex-1 truncate" title={file.name}>
                      {file.name}
                    </span>
                    <span className="shrink-0 text-sm text-ink-2 group-focus-within:hidden group-hover:hidden">{size(file.content.length)}</span>
                    <IconButton size="sm" label={`Remove ${file.name}`} className="hidden! group-focus-within:inline-flex! group-hover:inline-flex! [@media(hover:none)]:inline-flex!" onClick={() => void api().invoke('projects:remove-file', project.id, file.name).then((next) => (setProject(next), onChanged()))}>
                      <X size={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
            {project.files.length > 0 && (
              <div className="flex flex-col gap-1.5 pt-1">
                <div className="h-1.5 overflow-hidden rounded-xs bg-track">
                  <div className="h-full bg-accent" style={{ width: `${Math.min(100, (used / MAX_PROJECT_KNOWLEDGE_CHARS) * 100)}%` }} />
                </div>
                <span className="text-sm text-ink-2">{Math.round((used / MAX_PROJECT_KNOWLEDGE_CHARS) * 100)}% of the room for files</span>
              </div>
            )}
            {note && (
              <p role="status" className="text-sm text-ink-2">
                {note}
              </p>
            )}
          </section>
          <div className="-ml-2.5">
            <ConfirmButton
              variant="danger"
              size="sm"
              confirmLabel="Delete it? Its chats stay"
              onConfirm={() =>
                void api()
                  .invoke('projects:delete', project.id)
                  .then(() => {
                    onChanged()
                    onBack()
                  })
              }
            >
              Delete project
            </ConfirmButton>
          </div>
        </aside>
      </div>
    </div>
  )
}

export function ProjectsView({ projects, chats, open, onOpen, onStartChat, onChanged }: { projects: ProjectSummary[]; chats: ChatSummary[]; open: string | null; onOpen: (id: string | null) => void; onStartChat: (project: string, text: string) => void; onChanged: () => void }) {
  return (
    <div className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-240 flex-col px-8 pt-4 pb-16">
        {open ? <ProjectPage key={open} id={open} chats={chats} onBack={() => onOpen(null)} onStartChat={onStartChat} onChanged={onChanged} /> : <ProjectList projects={projects} chats={chats} onOpen={onOpen} onChanged={onChanged} />}
      </div>
    </div>
  )
}
