import { ChevronDown, Download, FileText, FolderClosed, PanelLeft, Pencil, RotateCcw, Settings2, Shield, ShieldAlert, Star, StarOff, Trash2, TriangleAlert } from 'lucide-react'
import { createPortal } from 'react-dom'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, cx, IconButton, Menu, MenuItem, MenuLabel, MenuSeparator, Notice } from '@scbrowser/ui'
import { CHAT_PERMISSIONS, CODER_EFFORTS, FULL_AUTO_WARNING, type AiState, type ChatPermission, type ChatSummary, type CoderEffort, type ModelRef, type ProjectSummary } from '@scbrowser/shared'
import { EffortBars, effortLabel } from '../code/Composer'
import { api } from '../api'
import { RenameBox } from '../SideColumn'
import { useFocusBack } from '../useFocusBack'
import { BOX_BUTTON, CHAT_CARD, CODE_BLOCK } from '../../shared/chatLook'
import { useCovers } from '../../shared/useCovers'

export type View = 'chat' | 'code'

/** Chat or Code: one control, at the top of the sidebar. */
export function ViewSwitch({ view, onChange, fill }: { view: View; onChange: (view: View) => void; /** Shares the sidebar's width evenly. */ fill?: boolean }) {
  return (
    <div role="tablist" aria-label="Assistant mode" className={cx('sc-seg sc-seg--sm', fill ? 'flex min-w-0 flex-1' : 'shrink-0')}>
      {(['chat', 'code'] as const).map((id) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => onChange(id)}>
          {id === 'chat' ? 'Chat' : 'Code'}
        </button>
      ))}
    </div>
  )
}

/** The top of either sidebar: the mode, and the button that folds the sidebar away. */
export function SidebarHead({ view, onView, onHide }: { view: View; onView: (view: View) => void; onHide: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-3">
      <ViewSwitch view={view} onChange={onView} fill />
      <IconButton label={view === 'code' ? 'Hide sessions' : 'Hide chats'} onClick={onHide}>
        <PanelLeft size={18} />
      </IconButton>
    </div>
  )
}

/** What the assistant may do in the browser without asking first, one press, a few choices. */
export function PermissionPicker({ permission, onChange }: { permission: ChatPermission; onChange: (next: ChatPermission) => void }) {
  const chosen = CHAT_PERMISSIONS.find((option) => option.id === permission) ?? CHAT_PERMISSIONS.find((option) => option.id === 'ask')!
  // Full auto is only ever turned on through its warning (1.1.7).
  const [warning, setWarning] = useState(false)
  const full = chosen.id === 'full'
  const Icon = full ? ShieldAlert : Shield
  return (
    <>
      <Menu
        label="What the assistant may do"
        placement="above"
        width="w-80"
        trigger={(props) => (
          <button type="button" {...props} aria-label={`Permissions: ${chosen.label}`} title={chosen.hint} className={cx(BOX_BUTTON, full && 'font-semibold text-danger!')}>
            <Icon aria-hidden size={14} className="shrink-0" />
            {/* In a narrow box, as beside a report, the icons stand for the words. */}
            <span className="@max-[30rem]:hidden">{chosen.label}</span>
            <ChevronDown aria-hidden size={14} className="shrink-0" />
          </button>
        )}
      >
        {(close) => (
          <>
            <MenuLabel>What it may do without asking first</MenuLabel>
            {CHAT_PERMISSIONS.map((option) => (
              <Fragment key={option.id}>
                {option.id === 'full' && <MenuSeparator />}
                <MenuItem
                  label={option.label}
                  hint={option.hint}
                  danger={option.id === 'full'}
                  checked={option.id === chosen.id}
                  onClick={() => {
                    close()
                    if (option.id === 'full' && !full) setWarning(true)
                    else onChange(option.id)
                  }}
                />
              </Fragment>
            ))}
          </>
        )}
      </Menu>
      {warning && (
        <FullAutoWarning
          onCancel={() => setWarning(false)}
          onAgree={() => {
            setWarning(false)
            onChange('full')
          }}
        />
      )}
    </>
  )
}

/** The one question Full auto asks: everything it will do without asking, said before it's on (1.1.7). */
export function FullAutoWarning({ onAgree, onCancel }: { onAgree: () => void; onCancel: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  useFocusBack()
  useCovers(root)
  return createPortal(
    <div
      ref={root}
      className="sc-app fixed inset-0 z-50 flex items-center justify-center bg-(--sc-scrim) p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onCancel()
      }}
    >
      <div role="alertdialog" aria-modal="true" aria-labelledby="full-auto-title" aria-describedby="full-auto-points" className="sc-popup flex w-full max-w-130 flex-col gap-4 rounded-lg p-6">
        <h2 id="full-auto-title" className="flex items-center gap-3">
          <TriangleAlert aria-hidden size={24} className="shrink-0 text-danger" />
          {FULL_AUTO_WARNING.title}
        </h2>
        <ul id="full-auto-points" className="flex list-disc flex-col gap-2 pl-5 marker:text-danger">
          {FULL_AUTO_WARNING.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <p className="text-ink-2">{FULL_AUTO_WARNING.still}</p>
        <Notice tone="problem">{FULL_AUTO_WARNING.advice}</Notice>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button autoFocus onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger-fill" onClick={onAgree}>
            {FULL_AUTO_WARNING.agree}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}

/** Above the box while Full auto is on, so it's never on unseen (1.1.7). */
export function FullAutoStrip({ onOff }: { onOff: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-danger-soft px-4 py-2 text-sm text-danger">
      <span className="min-w-0 flex-[1_1_16rem]">
        <span className="font-semibold">Full auto is on.</span> It acts without asking, except about passwords, cards and admin.
      </span>
      <button type="button" onClick={onOff} title="From the next message. Stop ends a reply that's running." className="shrink-0 rounded-xs font-semibold underline underline-offset-2">
        Back to Auto
      </button>
    </div>
  )
}

/** Terra Code's levels, with hints about questions rather than code changes. */
const CHAT_EFFORT_HINTS: Record<CoderEffort, string> = {
  low: 'A short think for simple questions',
  medium: 'A balance of speed and care',
  high: 'Thinks harder on tricky questions',
  xhigh: 'For hard problems. Slower, uses more',
  max: 'As much thought as it takes. Slowest'
}

/** How hard the model thinks, under the box beside the permissions. Picked, its reasoning shows folded above the reply. */
export function ThinkingPicker({ effort, onChange }: { effort: CoderEffort | null; onChange: (next: CoderEffort | null) => void }) {
  return (
    <Menu
      label="Thinking"
      placement="above"
      width="w-80"
      trigger={(props) => (
        <button type="button" {...props} aria-label={`Thinking: ${effortLabel(effort)}`} title="How hard the model thinks before it answers" className={BOX_BUTTON}>
          <EffortBars effort={effort} />
          <span className="@max-[30rem]:hidden">{effort ? effortLabel(effort) : 'Thinking'}</span>
          <ChevronDown aria-hidden size={14} className="shrink-0" />
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>How hard the model thinks before it answers</MenuLabel>
          {[{ id: null, label: 'Auto', hint: 'Quick, with no reasoning shown' }, ...CODER_EFFORTS.map((level) => ({ ...level, hint: CHAT_EFFORT_HINTS[level.id] }))].map((option) => (
            <MenuItem
              key={option.label}
              icon={<EffortBars effort={option.id} />}
              label={option.label}
              hint={option.hint}
              checked={effort === option.id}
              onClick={() => {
                close()
                onChange(option.id)
              }}
            />
          ))}
          <p className="px-2.5 pt-1 pb-1.5 text-xs text-ink-2">Higher is slower and uses more of your limit. Models without levels answer as usual.</p>
        </>
      )}
    </Menu>
  )
}

// Asked once a page: listing a provider's models can go over the network.
const modelLists = new Map<string, Promise<string[]>>()
const modelsOf = (id: string, typed: string[]) => {
  if (!modelLists.has(id))
    modelLists.set(
      id,
      api()
        .invoke('ai:models', id)
        .then(({ models }) => [...new Set([...typed, ...models])])
        .catch(() => typed)
    )
  return modelLists.get(id)!
}

/**
 * Try again: one press asks again on the same model; its menu asks again on
 * another model set up here, for this reply only, leaving the chat's model as it was (1.1.7).
 */
export function RetryMenu({ current, onRetry }: { current: string | null; onRetry: (model?: ModelRef) => void }) {
  const [state, setState] = useState<AiState | null>(null)
  const [lists, setLists] = useState<Record<string, string[]>>({})
  const load = () =>
    void api()
      .invoke('ai:state')
      .then((next) => {
        setState(next)
        for (const provider of next.providers) void modelsOf(provider.id, provider.models).then((models) => setLists((now) => ({ ...now, [provider.id]: models })))
      })
  return (
    <span className="flex items-center">
      <IconButton size="sm" label="Try again" side="bottom" onClick={() => onRetry()}>
        <RotateCcw size={14} />
      </IconButton>
      <Menu
        label="Try again with another model"
        width="w-64"
        onOpenChange={(open) => open && load()}
        trigger={(props) => (
          <button type="button" {...props} aria-label="Try again with another model" title="Try again with another model" className="-ml-1 grid h-8 w-4 place-items-center rounded-xs text-ink-nav hover:bg-hover aria-expanded:bg-hover">
            <ChevronDown aria-hidden size={14} />
          </button>
        )}
      >
        {(close) => (
          <>
            <MenuLabel>Try again with</MenuLabel>
            {state === null && <p className="px-2.5 pb-1 text-xs text-ink-2">Loading models…</p>}
            {state?.providers.map((provider) => {
              const models = lists[provider.id]
              return (
                <Fragment key={provider.id}>
                  {state.providers.length > 1 && <MenuLabel>{provider.name}</MenuLabel>}
                  {models === undefined ? (
                    <p className="px-2.5 pb-1 text-xs text-ink-2">Loading…</p>
                  ) : (
                    models.slice(0, 30).map((name) => (
                      <MenuItem
                        key={name}
                        label={name}
                        hint={name === current ? 'This reply’s model' : undefined}
                        onClick={() => {
                          close()
                          onRetry({ providerId: provider.id, model: name })
                        }}
                      />
                    ))
                  )}
                </Fragment>
              )
            })}
          </>
        )}
      </Menu>
    </span>
  )
}

/** A project's own model, for its page and for the box of a chat in it. */
export interface ProjectModelChoice {
  name: string
  model: ModelRef | null
  onPick: (model: ModelRef | null) => void
}

/**
 * The model chats use, picked from the box. AI setup has the rest. With `project` it's that project's,
 * and picking one leaves other chats as they are; `button` is how it looks on the project's page.
 */
export function ModelPicker({ model, onChanged, project, button }: { model: string | null | undefined; onChanged: () => void; project?: ProjectModelChoice; button?: string }) {
  const [state, setState] = useState<AiState | null>(null)
  const [lists, setLists] = useState<Record<string, string[]>>({})
  const load = () =>
    void api()
      .invoke('ai:state')
      .then((next) => {
        setState(next)
        for (const provider of next.providers) void modelsOf(provider.id, provider.models).then((models) => setLists((current) => ({ ...current, [provider.id]: models })))
      })
  const usual = state?.roles.chat
  const chosen = project ? project.model : usual
  return (
    <Menu
      label={project ? `Model for chats in ${project.name}` : 'Model for chats'}
      align="end"
      className="min-w-0"
      placement={button ? 'below' : 'above'}
      width="w-64"
      onOpenChange={(open) => open && load()}
      trigger={(props) => (
        <button type="button" {...props} title={project ? `The model chats in ${project.name} use` : 'The model chats use'} className={button ?? BOX_BUTTON}>
          <span className="min-w-0 truncate">{model ?? 'Choose a model'}</span>
          <ChevronDown aria-hidden size={14} className="shrink-0" />
        </button>
      )}
    >
      {(close) => (
        <>
          {state === null && <MenuLabel>Loading models…</MenuLabel>}
          {project && state && (
            <MenuItem
              label="Your usual model"
              hint={usual?.model}
              checked={!chosen}
              onClick={() => {
                close()
                project.onPick(null)
              }}
            />
          )}
          {state?.providers.map((provider) => {
            const models = lists[provider.id]
            return (
              <Fragment key={provider.id}>
                <MenuLabel>{provider.name}</MenuLabel>
                {models === undefined ? (
                  <p className="px-2.5 pb-1 text-xs text-ink-2">Loading…</p>
                ) : models.length === 0 ? (
                  <p className="px-2.5 pb-1 text-xs text-ink-2">No models listed</p>
                ) : (
                  models.map((name) => (
                    <MenuItem
                      key={name}
                      label={name}
                      checked={chosen?.providerId === provider.id && chosen.model === name}
                      onClick={() => {
                        close()
                        const picked = { providerId: provider.id, model: name }
                        if (project) project.onPick(picked)
                        else void api().invoke('ai:set-role', 'chat', picked).then(onChanged)
                      }}
                    />
                  ))
                )}
              </Fragment>
            )
          })}
          <MenuSeparator />
          <MenuItem
            icon={<Settings2 size={16} />}
            label="AI setup"
            onClick={() => {
              close()
              void api().invoke('browser:open', 'sc://ai/')
            }}
          />
        </>
      )}
    </Menu>
  )
}

/**
 * The open chat's name at the top, with what can be done to it: star it,
 * rename it, move it into a project, save it, or delete it.
 */
export function ChatTitle({ chat, projects, busy, onChanged, onExport, onExportPdf, onDelete, onOpenProject }: { chat: ChatSummary; projects: ProjectSummary[]; busy: boolean; onChanged: () => void; onExport: () => void; onExportPdf: () => void; onDelete: () => void; onOpenProject: (id: string) => void }) {
  const [renaming, setRenaming] = useState(false)
  const flag = (patch: { pinned?: boolean; name?: string | null; project?: string | null }) => void api().invoke('chats:flag', chat.id, patch).then(onChanged)
  const project = projects.find((one) => one.id === chat.project)
  const shown = chat.name ?? chat.title
  return (
    <div className="flex min-w-0 items-center gap-1">
      {project && (
        <>
          <button type="button" onClick={() => onOpenProject(project.id)} title="Open the project" className="flex h-9 min-w-0 items-center gap-2 rounded-md px-2.5 text-ink-2 transition-colors hover:bg-hover">
            <FolderClosed aria-hidden size={16} className="shrink-0" />
            <span className="max-w-40 truncate">{project.name}</span>
          </button>
          <span aria-hidden className="text-ink-2">/</span>
        </>
      )}
      {renaming ? (
        <RenameBox
          label="Chat name"
          value={shown}
          className="w-80"
          onDone={(name) => {
            setRenaming(false)
            if (name !== undefined) flag({ name })
          }}
        />
      ) : (
        <Menu
          label={`Options for ${shown}`}
          width="w-56"
          className="min-w-0"
          trigger={(props) => (
            <button type="button" {...props} className="flex h-9 w-full min-w-0 items-center gap-1.5 rounded-md px-2.5 font-semibold transition-colors hover:bg-hover aria-expanded:bg-hover">
              {chat.pinned && <Star aria-label="Starred" size={14} className="shrink-0 fill-current text-accent" />}
              <span className="max-w-[min(28rem,50vw)] min-w-0 truncate">{shown}</span>
              <ChevronDown aria-hidden size={16} className="shrink-0" />
            </button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={chat.pinned ? <StarOff size={16} /> : <Star size={16} />}
                label={chat.pinned ? 'Unstar' : 'Star'}
                onClick={() => {
                  close()
                  flag({ pinned: !chat.pinned })
                }}
              />
              <MenuItem
                icon={<Pencil size={16} />}
                label="Rename chat"
                onClick={() => {
                  close()
                  setRenaming(true)
                }}
              />
              <MenuItem
                icon={<Download size={16} />}
                label="Save chat as Markdown"
                disabled={busy}
                onClick={() => {
                  close()
                  onExport()
                }}
              />
              <MenuItem
                icon={<FileText size={16} />}
                label="Save chat as PDF"
                disabled={busy}
                onClick={() => {
                  close()
                  onExportPdf()
                }}
              />
              {projects.length > 0 && (
                <>
                  <MenuSeparator />
                  <MenuLabel>Project</MenuLabel>
                  <div tabIndex={-1} className="sc-scroll-quiet flex max-h-40 flex-col overflow-y-auto">
                    <MenuItem
                      label="None"
                      checked={!chat.project}
                      onClick={() => {
                        close()
                        flag({ project: null })
                      }}
                    />
                    {projects.map((one) => (
                      <MenuItem
                        key={one.id}
                        label={one.name}
                        checked={chat.project === one.id}
                        onClick={() => {
                          close()
                          flag({ project: one.id })
                        }}
                      />
                    ))}
                  </div>
                </>
              )}
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 size={16} />}
                label="Delete chat"
                onClick={() => {
                  close()
                  onDelete()
                }}
              />
            </>
          )}
        </Menu>
      )}
    </div>
  )
}

export { ToolSteps } from '../../shared/ToolSteps'

/** A reason written as sentences, rather than an address, a command or a tool's arguments, reads as text. */
export const isProse = (reason: string) => !/[{}<>\n`$|]|^\w+:\/\//.test(reason) && /[a-z]{3,} [a-z]{2,} [a-z]{2,}/i.test(reason) && /[.?!]$/.test(reason.trim())
/** Sentences in paragraphs, as a risky app's warning comes before the usual words: each must read as prose. */
const proseParagraphs = (reason: string): string[] | null => {
  const paragraphs = reason.split('\n\n')
  return paragraphs.every(isProse) ? paragraphs : null
}

/** A step in an app that types puts all of its text after this, as the question shortens it. */
const TYPES = '\n\nIt would type:\n'

export function ApprovalCard({ text, reason: given, always, onAnswer }: { text: string; reason: string; /** A third answer, in these words, that stands from now on. */ always?: string; onAnswer: (allow: boolean, always?: boolean) => void }) {
  const at = given.indexOf(TYPES)
  const reason = at === -1 ? given : given.slice(0, at)
  const typed = at === -1 ? null : given.slice(at + TYPES.length)
  const paragraphs = proseParagraphs(reason)
  return (
    <div role="group" aria-label={text} className={CHAT_CARD}>
      <p className="font-semibold [overflow-wrap:anywhere]">{text}</p>
      {reason &&
        (paragraphs ? (
          paragraphs.map((paragraph, index) => (
            <p key={index} className="max-w-[65ch] text-ink-2">
              {paragraph}
            </p>
          ))
        ) : (
          <code className={cx(CODE_BLOCK, 'max-h-24')}>{reason}</code>
        ))}
      {typed !== null && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-ink-2">It would type</span>
          <code aria-label="Text it would type" className={cx(CODE_BLOCK, 'max-h-40')}>
            {typed}
          </code>
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button variant="primary" onClick={() => onAnswer(true)}>
          Allow
        </Button>
        {always && (
          <Button title="From now on, on this computer. Take it back in Settings, under AI." onClick={() => onAnswer(true, true)}>
            {always}
          </Button>
        )}
        <Button onClick={() => onAnswer(false)}>Decline</Button>
      </div>
    </div>
  )
}

/** Shared with the side panel. */
export { ScrollToEnd } from '../../shared/ScrollToEnd'

/** A quiet line under the box, once there's a conversation. */
export const AiCaveat = ({ children }: { children?: ReactNode }) => <p className="px-1 text-center text-xs text-ink-2">{children ?? 'AI can get things wrong. Check what matters.'}</p>
