import { ArrowDown, Check, ChevronDown, ChevronRight, Download, FolderClosed, MessageSquare, PanelLeft, Pencil, Plug, Plus, Settings2, Shield, SquareTerminal, Star, StarOff, Trash2, Wrench } from 'lucide-react'
import { Fragment, useEffect, useState, type ReactNode, type RefObject } from 'react'
import { Button, cx, IconButton, Menu, MenuItem, MenuLabel, MenuSeparator } from '@scbrowser/ui'
import { CHAT_PERMISSIONS, CODER_EFFORTS, type AiState, type ChatPermission, type ChatSummary, type CoderEffort, type ProjectSummary } from '@scbrowser/shared'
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

/** The first row of a sidebar, as Claude's "New" is: a plain plus and the words, in the rows' own line. */
export function NewRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-8 w-full shrink-0 items-center gap-2.5 rounded-md px-2 text-left font-medium text-text transition-colors hover:bg-surface-hover active:bg-surface-active">
      <Plus aria-hidden size={15} strokeWidth={2} className="shrink-0" />
      {label}
    </button>
  )
}

/** A quiet word-and-chevron button in the box's foot, as Claude's desktop app has for its model and mode. */
export const footClass = 'flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap text-text-muted transition-colors hover:bg-surface-hover hover:text-text aria-expanded:bg-surface-hover aria-expanded:text-text'

/** What the assistant may do in the browser without asking first, as Claude's mode picker is: one press, three choices. */
export function PermissionPicker({ permission, onChange }: { permission: ChatPermission; onChange: (next: ChatPermission) => void }) {
  const chosen = CHAT_PERMISSIONS.find((option) => option.id === permission) ?? CHAT_PERMISSIONS[0]!
  return (
    <Menu
      label="What the assistant may do"
      placement="above"
      width="w-80"
      trigger={(props) => (
        <button type="button" {...props} aria-label={`Permissions: ${chosen.label}`} title={chosen.hint} className={footClass}>
          <Shield aria-hidden size={12} strokeWidth={1.75} className="shrink-0" />
          {/* In a narrow box, as beside a report, the icons stand for the words. */}
          <span className="@max-[30rem]:hidden">{chosen.label}</span>
          <ChevronDown aria-hidden size={12} strokeWidth={1.75} className="shrink-0 text-text-faint" />
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>What it may do in your browser without asking</MenuLabel>
          {CHAT_PERMISSIONS.map((option) => (
            <MenuItem
              key={option.id}
              label={option.label}
              hint={option.hint}
              checked={option.id === chosen.id}
              onClick={() => {
                close()
                onChange(option.id)
              }}
            />
          ))}
        </>
      )}
    </Menu>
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
          <p className="px-2 pt-1 pb-1.5 text-2xs leading-relaxed text-text-faint">Higher is slower and uses more of your limit. Models without levels answer as usual.</p>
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
export function ChatTitle({ chat, projects, busy, onChanged, onExport, onDelete, onOpenProject }: { chat: ChatSummary; projects: ProjectSummary[]; busy: boolean; onChanged: () => void; onExport: () => void; onDelete: () => void; onOpenProject: (id: string) => void }) {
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
          className="h-7 w-72 min-w-0 rounded-md border border-border-strong bg-field px-2 text-sm outline-none"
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

/**
 * What the reply did to answer (searches, pages read, tools used), as the Claude app shows tool use:
 * one quiet line naming the latest, which opens to the whole list.
 */
export function ToolSteps({ steps, working }: { steps: string[]; working: boolean }) {
  const [open, setOpen] = useState(false)
  const last = steps.at(-1) ?? ''
  return (
    <div className="flex w-full max-w-120 flex-col overflow-hidden rounded-lg border border-border text-xs">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-9 items-center gap-2 px-3 text-left text-text-muted transition-colors hover:bg-surface-hover hover:text-text">
        {working ? <span aria-hidden className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" /> : <Wrench aria-hidden size={13} strokeWidth={1.75} className="shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{working ? last : steps.length === 1 ? last : `${steps.length} steps · ${last}`}</span>
        <ChevronRight aria-hidden size={13} strokeWidth={1.75} className={cx('shrink-0 transition-transform duration-(--sc-duration-fast)', open && 'rotate-90')} />
      </button>
      {open && (
        <ol className="flex flex-col gap-1 border-t border-border px-3 py-2 text-text-muted">
          {steps.map((step, index) => (
            <li key={index} className="flex min-w-0 items-center gap-2">
              <Check aria-hidden size={12} strokeWidth={2} className="shrink-0 text-accent" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{step}</span>
            </li>
          ))}
          {working && <Thinking label="Working" />}
        </ol>
      )}
    </div>
  )
}

/** A reason written as sentences, rather than an address, a command or a tool's arguments, reads as text. */
export const isProse = (reason: string) => !/[{}<>\n`$|]|^\w+:\/\//.test(reason) && /[a-z]{3,} [a-z]{2,} [a-z]{2,}/i.test(reason) && /[.?!]$/.test(reason.trim())

/** A step in an app that types puts all of its text after this, as the question shortens it. */
const TYPES = '\n\nIt would type:\n'

export function ApprovalCard({ text, reason: given, onAnswer }: { text: string; reason: string; onAnswer: (allow: boolean) => void }) {
  const at = given.indexOf(TYPES)
  const reason = at === -1 ? given : given.slice(0, at)
  const typed = at === -1 ? null : given.slice(at + TYPES.length)
  return (
    <div role="group" aria-label={text} className="flex flex-col gap-2.5 rounded-lg border border-border-strong bg-surface p-3.5">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Plug aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-text-muted" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
      </div>
      {reason &&
        (isProse(reason) ? (
          <p className="max-w-prose text-xs leading-relaxed text-text-muted">{reason}</p>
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

/** A round button over the end of the conversation, shown once the newest message is out of sight. */
export function ScrollToEnd({ log, watch }: { log: RefObject<HTMLElement | null>; /** Anything that changes the conversation's height. */ watch: unknown }) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    const box = log.current
    if (!box) return
    const check = () => setAway(box.scrollHeight - box.scrollTop - box.clientHeight > 240)
    check()
    box.addEventListener('scroll', check, { passive: true })
    return () => box.removeEventListener('scroll', check)
  }, [log, watch])
  if (!away) return null
  return (
    <button
      type="button"
      aria-label="Go to the newest message"
      onClick={() => log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })}
      className="sc-glass absolute bottom-3 left-1/2 z-10 grid size-8 -translate-x-1/2 place-items-center rounded-full border border-border text-text-muted shadow-2 transition-colors hover:text-text"
    >
      <ArrowDown size={15} strokeWidth={1.75} />
    </button>
  )
}

/** A quiet line under the box, once there's a conversation. */
export const AiCaveat = ({ children }: { children?: ReactNode }) => <p className="px-1 text-center text-2xs text-text-faint">{children ?? 'AI can get things wrong. Check what matters.'}</p>
