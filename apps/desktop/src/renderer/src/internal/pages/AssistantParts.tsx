import { ChevronDown, Download, FileText, FolderClosed, MessageSquare, PanelLeft, Pencil, Plug, Plus, Settings2, RotateCcw, Shield, ShieldAlert, SquareTerminal, Star, StarOff, Trash2, TriangleAlert } from 'lucide-react'
import { createPortal } from 'react-dom'
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Button, cx, IconButton, Menu, MenuItem, MenuLabel, MenuSeparator } from '@scbrowser/ui'
import { CHAT_PERMISSIONS, CODER_EFFORTS, FULL_AUTO_WARNING, type AiState, type ChatPermission, type ChatSummary, type CoderEffort, type ModelRef, type ProjectSummary } from '@scbrowser/shared'
import { EffortBars, effortLabel } from '../code/Composer'
import { Thinking } from '../../shared/ReplyContent'
import { api } from '../api'
import { isComposing } from '../../shared/composing'

export type View = 'chat' | 'code'

/** Chat or Code, as the Claude app switches between them: one control, at the top of the sidebar. */
export function ViewSwitch({ view, onChange, fill }: { view: View; onChange: (view: View) => void; /** Shares the sidebar's width evenly. */ fill?: boolean }) {
  const option = (id: View, label: string, Icon: typeof MessageSquare) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === id}
      onClick={() => onChange(id)}
      className={cx(
        'flex h-7 items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
        fill && 'flex-1',
        view === id ? 'bg-surface text-text shadow-[0_0_0_1px_var(--sc-border),0_1px_2px_oklch(0_0_0/0.06)]' : 'text-text-muted hover:text-text'
      )}
    >
      <Icon aria-hidden size={13} strokeWidth={1.75} />
      {label}
    </button>
  )
  return (
    <div role="tablist" aria-label="Assistant mode" className={cx('flex items-center gap-0.5 rounded-md bg-surface-active p-0.5', fill ? 'min-w-0 flex-1' : 'shrink-0')}>
      {option('chat', 'Chat', MessageSquare)}
      {option('code', 'Code', SquareTerminal)}
    </div>
  )
}

/** The top of either sidebar: the mode, and the button that folds the sidebar away. */
export function SidebarHead({ view, onView, onHide }: { view: View; onView: (view: View) => void; onHide: () => void }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1.5 px-2.5">
      <ViewSwitch view={view} onChange={onView} fill />
      <IconButton size="sm" label={view === 'code' ? 'Hide sessions' : 'Hide chats'} onClick={onHide}>
        <PanelLeft size={15} strokeWidth={1.75} />
      </IconButton>
    </div>
  )
}

/** The first thing in a sidebar: a bordered button, as scSpace's "New chat" is, so it reads as the one action. */
export function NewRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-full shrink-0 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-left font-medium text-text shadow-1 transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring active:bg-surface-active"
    >
      <Plus aria-hidden size={14} strokeWidth={2} className="shrink-0 text-text-muted" />
      {label}
    </button>
  )
}

/** A quiet word-and-chevron button in the box's foot, as Claude's desktop app has for its model and mode. */
export const footClass = 'flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap text-text-muted transition-colors hover:bg-surface-hover hover:text-text aria-expanded:bg-surface-hover aria-expanded:text-text'

/** What the assistant may do in the browser without asking first, as Claude's mode picker is: one press, a few choices. */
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
          <button type="button" {...props} aria-label={`Permissions: ${chosen.label}`} title={chosen.hint} className={cx(footClass, full && 'font-medium text-danger! hover:bg-danger/10')}>
            <Icon aria-hidden size={12} strokeWidth={1.75} className="shrink-0" />
            {/* In a narrow box, as beside a report, the icons stand for the words. */}
            <span className="@max-[30rem]:hidden">{chosen.label}</span>
            <ChevronDown aria-hidden size={12} strokeWidth={1.75} className="shrink-0 opacity-60" />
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
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[oklch(0_0_0/0.45)] p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onCancel()
      }}
    >
      <div role="alertdialog" aria-modal="true" aria-labelledby="full-auto-title" aria-describedby="full-auto-points" className="flex w-full max-w-120 flex-col gap-4 rounded-lg border-2 border-danger bg-surface p-6 shadow-2">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-danger/12 text-danger">
            <TriangleAlert aria-hidden size={22} strokeWidth={2} />
          </span>
          <h2 id="full-auto-title" className="text-lg font-semibold text-text">
            {FULL_AUTO_WARNING.title}
          </h2>
        </div>
        <ul id="full-auto-points" className="flex list-disc flex-col gap-2 pl-5 text-sm text-text marker:text-danger">
          {FULL_AUTO_WARNING.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <p className="text-sm text-text-muted">{FULL_AUTO_WARNING.still}</p>
        <p className="rounded-md bg-danger/10 px-3 py-2 text-sm font-medium text-danger">{FULL_AUTO_WARNING.advice}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button autoFocus onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" className="bg-danger! text-[oklch(0.99_0_0)]!" onClick={onAgree}>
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
    <div role="status" className="flex items-center gap-2 rounded-md border border-danger/40 bg-danger/8 px-3 py-1.5 text-xs text-danger">
      <ShieldAlert aria-hidden size={13} strokeWidth={2} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">Full auto is on.</span> It acts without asking, except about passwords, cards and admin.
      </span>
      <button type="button" onClick={onOff} title="From the next message. Stop ends a reply that's running." className="shrink-0 rounded-sm px-1.5 py-0.5 font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring">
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
  xhigh: 'Deep work on hard problems. Slower, uses more',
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
        <button type="button" {...props} aria-label={`Thinking: ${effortLabel(effort)}`} title="How hard the model thinks before it answers" className={footClass}>
          <EffortBars effort={effort} />
          <span className="@max-[30rem]:hidden">{effort ? effortLabel(effort) : 'Thinking'}</span>
          <ChevronDown aria-hidden size={12} strokeWidth={1.75} className="shrink-0 text-text-faint" />
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>How hard the model thinks before it answers</MenuLabel>
          {[{ id: null, label: 'Auto', hint: 'Quick answers, with no reasoning shown' }, ...CODER_EFFORTS.map((level) => ({ ...level, hint: CHAT_EFFORT_HINTS[level.id] }))].map((option) => (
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
          <p className="px-2 pt-1 pb-1.5 text-2xs leading-[1.6] text-text-faint">Higher is slower and uses more of your limit. Models without levels answer as usual.</p>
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
 * Try again, as Claude's retry is: one press asks again on the same model; its menu asks again on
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
        <RotateCcw size={12} strokeWidth={1.75} />
      </IconButton>
      <Menu
        label="Try again with another model"
        width="w-64"
        onOpenChange={(open) => open && load()}
        trigger={(props) => (
          <button type="button" {...props} aria-label="Try again with another model" title="Try again with another model" className="-ml-1 flex h-6 w-3.5 items-center justify-center rounded-sm text-text-faint hover:bg-surface-hover hover:text-text aria-expanded:bg-surface-hover">
            <ChevronDown aria-hidden size={11} strokeWidth={1.75} />
          </button>
        )}
      >
        {(close) => (
          <>
            <MenuLabel>Try again with</MenuLabel>
            {state === null && <p className="px-2 pb-1 text-xs text-text-faint">Loading models…</p>}
            {state?.providers.map((provider) => {
              const models = lists[provider.id]
              return (
                <Fragment key={provider.id}>
                  {state.providers.length > 1 && <MenuLabel>{provider.name}</MenuLabel>}
                  {models === undefined ? (
                    <p className="px-2 pb-1 text-xs text-text-faint">Loading…</p>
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

/** The model chats use, picked from the box as in the Claude app. AI settings still has the rest. */
export function ModelPicker({ model, onChanged }: { model: string | null | undefined; onChanged: () => void }) {
  const [state, setState] = useState<AiState | null>(null)
  const [lists, setLists] = useState<Record<string, string[]>>({})
  const load = () =>
    void api()
      .invoke('ai:state')
      .then((next) => {
        setState(next)
        for (const provider of next.providers) void modelsOf(provider.id, provider.models).then((models) => setLists((current) => ({ ...current, [provider.id]: models })))
      })
  const chosen = state?.roles.chat
  return (
    <Menu
      label="Model for chats"
      align="end"
      placement="above"
      width="w-64"
      onOpenChange={(open) => open && load()}
      trigger={(props) => (
        <button type="button" {...props} title="The model chats use" className={footClass}>
          <span className="max-w-44 truncate @max-[30rem]:max-w-28">{model ?? 'Choose a model'}</span>
          <ChevronDown aria-hidden size={12} strokeWidth={1.75} className="shrink-0 text-text-faint" />
        </button>
      )}
    >
      {(close) => (
        <>
          {state === null && <MenuLabel>Loading models…</MenuLabel>}
          {state?.providers.map((provider) => {
            const models = lists[provider.id]
            return (
              <Fragment key={provider.id}>
                <MenuLabel>{provider.name}</MenuLabel>
                {models === undefined ? (
                  <p className="px-2 pb-1 text-xs text-text-faint">Loading…</p>
                ) : models.length === 0 ? (
                  <p className="px-2 pb-1 text-xs text-text-faint">No models listed</p>
                ) : (
                  models.map((name) => (
                    <MenuItem
                      key={name}
                      label={name}
                      checked={chosen?.providerId === provider.id && chosen.model === name}
                      onClick={() => {
                        close()
                        void api().invoke('ai:set-role', 'chat', { providerId: provider.id, model: name }).then(onChanged)
                      }}
                    />
                  ))
                )}
              </Fragment>
            )
          })}
          <MenuSeparator />
          <MenuItem
            icon={<Settings2 size={14} strokeWidth={1.75} />}
            label="AI settings"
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
 * The open chat's name at the top, with what can be done to it, as in the Claude app: star it,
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
          <button type="button" onClick={() => onOpenProject(project.id)} title="Open the project" className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-sm text-text-muted transition-colors hover:bg-surface-hover hover:text-text">
            <FolderClosed aria-hidden size={13} strokeWidth={1.75} className="shrink-0" />
            <span className="max-w-40 truncate">{project.name}</span>
          </button>
          <span aria-hidden className="text-text-faint">/</span>
        </>
      )}
      {renaming ? (
        <input
          aria-label="Chat name"
          autoFocus
          defaultValue={shown}
          maxLength={80}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            setRenaming(false)
            const next = e.currentTarget.value.trim()
            if (next !== shown) flag({ name: next || null })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isComposing(e)) e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.currentTarget.value = shown
              e.currentTarget.blur()
            }
          }}
          className="h-7 w-72 min-w-0 rounded-md border border-border-strong bg-field px-2 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
        />
      ) : (
        <Menu
          label={`Options for ${shown}`}
          width="w-56"
          trigger={(props) => (
            <button type="button" {...props} className="flex h-7 min-w-0 items-center gap-1 rounded-md px-2 text-sm font-medium text-text transition-colors hover:bg-surface-hover">
              {chat.pinned && <Star aria-label="Starred" size={12} strokeWidth={1.75} className="shrink-0 fill-current text-text-muted" />}
              <span className="max-w-[min(28rem,50vw)] truncate">{shown}</span>
              <ChevronDown aria-hidden size={13} strokeWidth={1.75} className="shrink-0 text-text-muted" />
            </button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon={chat.pinned ? <StarOff size={14} strokeWidth={1.75} /> : <Star size={14} strokeWidth={1.75} />}
                label={chat.pinned ? 'Unstar' : 'Star'}
                onClick={() => {
                  close()
                  flag({ pinned: !chat.pinned })
                }}
              />
              <MenuItem
                icon={<Pencil size={14} strokeWidth={1.75} />}
                label="Rename"
                onClick={() => {
                  close()
                  setRenaming(true)
                }}
              />
              <MenuItem
                icon={<Download size={14} strokeWidth={1.75} />}
                label="Save chat as Markdown"
                disabled={busy}
                onClick={() => {
                  close()
                  onExport()
                }}
              />
              <MenuItem
                icon={<FileText size={14} strokeWidth={1.75} />}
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
                  <div className="sc-scroll-quiet flex max-h-40 flex-col overflow-y-auto">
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
                icon={<Trash2 size={14} strokeWidth={1.75} />}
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

export function ApprovalCard({ text, reason: given, onAnswer }: { text: string; reason: string; onAnswer: (allow: boolean) => void }) {
  const at = given.indexOf(TYPES)
  const reason = at === -1 ? given : given.slice(0, at)
  const typed = at === -1 ? null : given.slice(at + TYPES.length)
  const paragraphs = proseParagraphs(reason)
  return (
    <div role="group" aria-label={text} className="flex flex-col gap-2.5 rounded-lg border border-border-strong bg-surface p-3.5">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Plug aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-text-muted" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
      </div>
      {reason &&
        (paragraphs ? (
          paragraphs.map((paragraph, index) => (
            <p key={index} className="max-w-[65ch] text-xs leading-[1.6] text-text-muted">
              {paragraph}
            </p>
          ))
        ) : (
          <code className="sc-scroll-quiet max-h-24 overflow-auto rounded-md bg-surface-hover px-2 py-1.5 font-mono text-2xs whitespace-pre-wrap [overflow-wrap:anywhere] text-text-muted">{reason}</code>
        ))}
      {typed !== null && (
        <div className="flex flex-col gap-1">
          <span className="text-2xs text-text-faint">It would type</span>
          <code aria-label="Text it would type" className="sc-scroll-quiet max-h-40 overflow-auto rounded-md bg-surface-hover px-2 py-1.5 font-mono text-2xs whitespace-pre-wrap [overflow-wrap:anywhere] text-text">{typed}</code>
        </div>
      )}
      <div className="flex justify-end gap-1.5">
        <Button variant="ghost" onClick={() => onAnswer(false)}>
          Decline
        </Button>
        <Button variant="primary" onClick={() => onAnswer(true)}>
          Allow
        </Button>
      </div>
    </div>
  )
}

/** Shared with the side panel. */
export { ScrollToEnd } from '../../shared/ScrollToEnd'

/** A quiet line under the box, once there's a conversation. */
export const AiCaveat = ({ children }: { children?: ReactNode }) => <p className="px-1 text-center text-2xs text-text-faint">{children ?? 'AI can get things wrong. Check what matters.'}</p>
