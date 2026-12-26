import { AtSign, Columns2, Download, FileText, Globe, Hand, History, Maximize2, MessageCircleDashed, PenLine, Quote, Square, SquarePen, Trash2, X } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, Chip, cx, IconButton } from '@scbrowser/ui'
import { MEMORY_FULL, calendarDaysBetween, CODER_EFFORTS, CONTINUE_PROMPT, isCodeChat, REPLY_STYLES, contextWindowFor, type ChatSummary, isHttpUrl, noteMarkdown, reportVersions, shortCount, shownMessage, splitRemember, SUMMARISE_PROMPT, effectiveUrl, PDF_PAGE_URL, summarisePromptFor, VIDEO_SUMMARY_PROMPT, retryText } from '@scbrowser/shared'
import { splitPartner, useAssistant, type Turn } from '../state/assistant'
import { useActiveTab, useTabs } from '../state/tabs'
import { CopyReply, RememberOffer, ReplyContent, ReplyError, RetryReply, SaveNoteReply, SpeakReply, Thinking, type OpenSource } from '../shared/ReplyContent'
import { ATTACHED, BOX, BOX_TEXT, CHAT_CARD, ON_BOX, SAID, UNDER_MESSAGE } from '../shared/chatLook'
import { QuoteSelection } from '../shared/QuoteSelection'
import { CUT_OFF } from '../shared/stopNotes'
import { ReportPane } from '../shared/ReportPane'
import { pasteCleanly } from '../shared/pasteCleanly'
import { isComposing } from '../shared/composing'
import { pictureData, pictureFile } from '../shared/pastedPicture'
import { ResizeHandle } from '../shared/ResizeHandle'
import { SIDE_PANEL } from '../shared/sidePanel'
import { PlanCard } from '../shared/PlanCard'
import { ToolSteps } from '../shared/ToolSteps'
import { ReasoningBlock } from '../shared/ReasoningBlock'
import { ScrollToEnd } from '../shared/ScrollToEnd'
import { SentText } from '../shared/SentText'
import { useEscapeStops } from '../shared/useEscapeStops'
import { AppsNotice, APPS_SETTING_ADDRESS } from '../shared/AppsNotice'
import { useApp } from '../state/app'
import { AiNetworkHelp } from '../shared/AiNetworkHelp'
import { VoiceButton } from '../shared/VoiceButton'

const openSource: OpenSource = (source, target) => void window.scb.invoke('ai:open-source', { tabId: source.tabId, url: source.url }, target)

function contextLabel({ truncated, source }: Turn) {
  const what = source === 'transcript' ? 'the transcript of ' : source === 'pdf' ? 'the PDF ' : ''
  return `Read ${truncated ? `the start of ${what || ''}` : what}`
}

const when = (time: number) => {
  const days = calendarDaysBetween(time, Date.now())
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** A small heading over a part of the panel. */
const PanelLabel = ({ children }: { children: ReactNode }) => <h3 className="px-2 pb-1 text-sm! leading-normal! font-regular! tracking-normal! text-ink-2">{children}</h3>

function ChatList() {
  // Terra Code's sessions open on the assistant page only, and archived chats are out of the way there too.
  const chats = (useAssistant((s) => s.chats) ?? []).filter((chat) => !isCodeChat(chat.id) && !chat.archived)
  const { openChat, deleteChat } = useAssistant.getState()
  if (chats.length === 0) return <p className="p-5 text-ink-2">Chats you have here are kept on this device, to pick up again.</p>
  return (
    <div className="flex min-h-0 flex-1 flex-col px-3">
      <PanelLabel>Saved chats</PanelLabel>
      <ul aria-label="Saved chats" className="sc-scroll-quiet min-h-0 flex-1 overflow-y-auto pb-3">
        {chats.map((chat) => (
          <li key={chat.id} className={cx(CHAT_ROW, 'group pr-1!')}>
            <button type="button" onClick={() => openChat(chat.id)} className="flex h-full min-w-0 flex-1 items-center gap-3 text-left">
              <span className="min-w-0 flex-1 truncate">{chat.title}</span>
              <span className="shrink-0 pr-1 text-xs text-ink-2 group-focus-within:hidden group-hover:hidden">{when(chat.updatedAt)}</span>
            </button>
            <IconButton size="sm" label="Delete chat" className="hidden! group-focus-within:inline-flex! group-hover:inline-flex! [@media(hover:none)]:inline-flex!" onClick={() => deleteChat(chat.id)}>
              <Trash2 size={14} />
            </IconButton>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A chat, or a way to start one, as a row. */
const CHAT_ROW = 'flex min-h-10 w-full items-center gap-3 rounded-md px-2 text-left hover:bg-panel focus-within:bg-panel'

const PAGE_STARTERS = [
  { label: 'Summarise this page', prompt: SUMMARISE_PROMPT },
  { label: 'Pull out the key points', prompt: 'List the key points of this page as short bullets.' },
  { label: 'Explain it simply', prompt: 'Explain this page simply, as if I know nothing about the topic.' }
]

const MENTION = /(^|\s)@([^\s]*)$/

interface PickerItem {
  id: string
  label: string
  run: () => void
}

function ComposerPicker({ items, selected }: { items: PickerItem[]; selected: number }) {
  const list = useRef<HTMLUListElement>(null)
  // More tabs than fit scroll with the arrow keys, so Enter never picks one that's out of sight.
  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <ul ref={list} role="listbox" aria-label="Suggestions" className="sc-popup flex max-h-52 flex-col overflow-y-auto p-1.5">
      {items.map((item, index) => (
        <li key={item.id} role="option" aria-selected={index === selected}>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault()
              item.run()
            }}
            className={cx('h-9 w-full truncate rounded-sm px-2.5 text-left', index === selected ? 'bg-accent-soft text-on-accent-soft' : 'hover:bg-soft')}
          >
            {item.label}
          </button>
        </li>
      ))}
    </ul>
  )
}

const openLink = (href: string) => void window.scb.invoke('tabs:open-in-background', href)

const setResizing = (resizing: boolean) => void window.scb.invoke('layout:resizing', resizing)
const MIN_PANEL = 300
const MAX_PANEL = 720

/** The report beside the panel. It takes its room from the page, as the panel itself does. */
export function AssistantReport() {
  const report = useAssistant((s) => s.report)
  const turns = useAssistant((s) => s.turns)
  const streaming = useAssistant((s) => !!s.streamId)
  const ready = useAssistant((s) => s.status.ready)
  const chatId = useAssistant((s) => s.chatId)
  const saved = useApp((s) => s.settings.reportWidth)
  const [width, setWidth] = useState<number | null>(null)
  const { close, showReport, reviseReport } = useAssistant.getState()
  if (!report) return null
  return (
    <ReportPane
      card
      report={report}
      versions={reportVersions(turns, report.title)}
      onSelect={showReport}
      onRevise={ready ? reviseReport : undefined}
      busy={streaming}
      width={width ?? saved}
      onWidth={setWidth}
      onWidthCommit={(reportWidth) => void window.scb.invoke('settings:set', { reportWidth })}
      onDragging={setResizing}
      save={(title, format, content) => window.scb.invoke('report:save', title, format, content)}
      onClose={() => showReport(null)}
      onExpand={
        chatId
          ? () => {
              // The new tab gets the whole window, rather than what's left beside these.
              close()
              void window.scb.invoke('ai:open-chat', chatId)
            }
          : undefined
      }
    />
  )
}

/** This chat's tokens and cost on one quiet line, with how full the model's context is. */
function StatusLine() {
  const usage = useAssistant((s) => s.usage)
  const model = useAssistant((s) => s.status.model)
  const compacting = useAssistant((s) => s.compacting)
  const summary = useAssistant((s) => s.summary)
  if (!model) return <span />
  const window = contextWindowFor(model)
  const share = Math.min(1, usage.context / window)
  const used = usage.input + usage.output
  return (
    <span className="flex min-w-0 items-center gap-1.5 truncate tabular-nums" title={used ? `${usage.input.toLocaleString()} tokens in, ${usage.output.toLocaleString()} out in this chat${usage.context ? `. The last request carried about ${usage.context.toLocaleString()} of roughly ${window.toLocaleString()}` : ''}. /compact sums up older messages to make room.` : undefined}>
      {used > 0 && (
        <>
          <span className="shrink-0">{shortCount(used)} tokens</span>
          {usage.cost !== null && usage.cost >= 0.005 && <span className="shrink-0">· ${usage.cost.toFixed(2)}</span>}
          <span aria-hidden>·</span>
          <span role="meter" aria-label="Context used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="flex shrink-0 items-center gap-1">
            <span aria-hidden className="relative h-1.5 w-7 overflow-hidden rounded-xs bg-track">
              <span className={cx('absolute inset-y-0 left-0', share > 0.8 ? 'bg-danger' : 'bg-accent')} style={{ width: `${Math.max(4, share * 100)}%` }} />
            </span>
            {Math.round(share * 100)}%
          </span>
        </>
      )}
      {compacting ? <span className="shrink-0">{used > 0 && '· '}Summing up…</span> : summary ? <span className="shrink-0">{used > 0 && '· '}summed up</span> : null}
    </span>
  )
}

function Message({ turn, streaming, newest, index, question }: { turn: Turn; streaming: boolean; newest: boolean; index: number; question: string | null }) {
  const ready = useAssistant((s) => s.status.ready)
  const model = useAssistant((s) => s.status.model)
  const report = useAssistant((s) => s.report)
  const chatId = useAssistant((s) => s.chatId)
  const waiting = useAssistant((s) => newest && streaming && s.approval !== null)
  const tab = useActiveTab()
  const offered = turn.role === 'assistant' && !streaming ? splitRemember(turn.content) : null
  const answer = offered?.text ?? turn.content
  const saveNote = () => {
    const page = turn.pageTitle && tab && tab.title === turn.pageTitle && /^https?:/.test(tab.url) ? { title: turn.pageTitle, url: tab.url } : null
    return window.scb.invoke('notes:save', noteMarkdown(answer, { question, page, date: new Date() }), question ?? turn.pageTitle ?? 'Answer')
  }
  const { showReport } = useAssistant.getState()
  if (turn.role === 'user') {
    return (
      <div className="group/ask -mb-5 ml-8 flex flex-col items-end gap-1.5 self-end">
        {turn.image && <img src={turn.image} alt="Picture you sent" draggable={false} className="max-h-40 max-w-full rounded-lg object-contain" />}
        <SentText text={shownMessage(turn.content)} className={cx(SAID, 'px-3.5! py-2!')} />
        <div className={cx(UNDER_MESSAGE, '-mt-1 opacity-0 group-focus-within/ask:opacity-100 group-hover/ask:opacity-100')}>
          <CopyReply text={shownMessage(turn.content)} label="Copy message" />
        </div>
      </div>
    )
  }
  return (
    <div data-reply className="group/reply flex flex-col gap-2 select-text">
      <h2 className="sr-only">scAI</h2>
      {/* The model is named under the box, so a reply only names it when another one wrote it. */}
      {turn.model && turn.model !== model && (
        <p className="truncate text-sm text-ink-2" title="The model that wrote this reply">
          {turn.model}
        </p>
      )}
      {turn.pageTitle && (
        <div className="flex items-center gap-2 text-sm text-ink-2">
          <FileText aria-hidden size={16} className="shrink-0" />
          <span className="truncate">
            {contextLabel(turn)}
            {turn.pageTitle}
          </span>
        </div>
      )}
      {turn.notice === 'apps' && <AppsNotice onTurnOff={() => void window.scb.invoke('tabs:create', APPS_SETTING_ADDRESS)} />}
      {turn.plan && <PlanCard steps={turn.plan} working={streaming} tokens={turn.tokens} />}
      {turn.thinking?.trim() && <ReasoningBlock text={turn.thinking} live={streaming && !turn.content} />}
      {/* One quiet line for what it did, opening to the whole list: a long task in an app takes hundreds of steps (1.1.6). */}
      {turn.steps && turn.steps.length > 0 && <ToolSteps steps={turn.steps} working={streaming && !turn.content} />}
      {turn.content && (
        <ReplyContent
          text={turn.content}
          onOpenLink={openLink}
          onOpenReport={showReport}
          openReport={report}
          streaming={streaming}
          sources={turn.sources}
          onOpenSource={openSource}
          onRetry={newest && ready ? () => useAssistant.getState().retry() : undefined}
          onAnswer={newest && ready && !streaming ? (text) => useAssistant.getState().answer(text) : undefined}
        />
      )}
      {streaming && turn.retrying ? <Thinking label={retryText(turn.retrying)} /> : streaming && !turn.content && !waiting && <Thinking />}
      {offered?.remember && !turn.remembered && <RememberOffer text={offered.remember} onAnswer={(keep) => useAssistant.getState().settleRemember(index, keep, offered.remember!)} />}
      {offered?.remember && turn.remembered === 'kept' && <p className="text-sm text-ink-2">Remembered. Change it in AI setup, under Memory.</p>}
      {offered?.remember && turn.remembered === 'full' && <p className="text-sm text-danger">{MEMORY_FULL}</p>}
      {!streaming && turn.content && (
        <div className={cx(UNDER_MESSAGE, '-ml-1.5 opacity-0 group-focus-within/reply:opacity-100 group-hover/reply:opacity-100')}>
          <CopyReply text={answer} />
          <SaveNoteReply onSave={saveNote} />
          <SpeakReply id={`panel:${chatId ?? 'new'}:${index}`} text={answer} />
          {newest && ready && !turn.error && <RetryReply onRetry={() => useAssistant.getState().retry()} />}
        </div>
      )}
      {turn.note && (
        <p className="flex items-center gap-3 text-ink-2">
          {turn.note}
          {turn.note === CUT_OFF && turn.content && newest && !streaming && ready && (
            <Button size="sm" onClick={() => useAssistant.getState().sendPlain(CONTINUE_PROMPT)}>
              Continue
            </Button>
          )}
        </p>
      )}
      {turn.error &&
        (turn.network ? (
          <AiNetworkHelp
            compact
            message={turn.error}
            loadHasVpn={loadHasVpn}
            useVpn={() => window.scb.invoke('vpn:use-default')}
            onRetry={() => useAssistant.getState().retry()}
            onOpenVpn={() => void window.scb.invoke('tabs:create', 'sc://vpn/')}
          />
        ) : (
          <ReplyError message={turn.error} onRetry={newest && ready ? () => useAssistant.getState().retry() : undefined} />
        ))}
    </div>
  )
}

/** Unsent messages by chat ('new' for a chat not started yet), so switching chats in the panel keeps each one's (1.1.6). */
const drafts = new Map<string, string>()

const loadHasVpn = () => window.scb.invoke('vpn:summary').then((summary) => (summary.installed ? summary.available : ('removed' as const)))

export function AssistantPanel() {
  const { open, status, turns, streamId, includePage, selection, image, focusRequest, chats, mentions, agentMode: actOnPage, approval, webSearch, chatId, temporary } = useAssistant()
  const { close, reset, send, stop, setIncludePage, clearSelection, clearImage, toggleChats, mention, unmention, setAgentMode, answerApproval, setWebSearch, setTemporary } = useAssistant.getState()
  const replyStyle = useApp((s) => s.settings.replyStyle)
  const effort = useApp((s) => s.settings.assistantEffort)
  const statusLine = useApp((s) => s.settings.assistantStatusLine)
  const voiceInput = useApp((s) => s.settings.voiceInput)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const summary = useAssistant((s) => s.summary)
  const style = REPLY_STYLES.find((option) => option.id === replyStyle)
  const allTabs = useTabs((s) => s.tabs)
  const [pickerIndex, setPickerIndex] = useState(0)
  const tab = useActiveTab()
  const [draft, setDraft] = useState('')
  const draftRef = useRef(draft)
  draftRef.current = draft
  const draftChat = useRef<string | null>(chatId)
  // Another chat brings back what was left typed in it; what was typed here waits for this one.
  useEffect(() => {
    if (draftChat.current === chatId) return
    // A new chat's first message (a starter, or a question from a menu) gives it a name: what's being typed stays.
    if (draftChat.current === null && useAssistant.getState().streamId) return void (draftChat.current = chatId)
    const before = draftChat.current ?? 'new'
    if (draftRef.current.trim()) drafts.set(before, draftRef.current)
    else drafts.delete(before)
    draftChat.current = chatId
    setDraft(drafts.get(chatId ?? 'new') ?? '')
  }, [chatId])
  /** The last few chats, to carry on from the empty panel. */
  const [recent, setRecent] = useState<ChatSummary[]>([])
  const empty = turns.length === 0
  useEffect(() => {
    if (!open || !empty) return
    void window.scb.invoke('chats:list').then((list) => setRecent(list.filter((chat) => !isCodeChat(chat.id) && !chat.archived).slice(0, 3)))
  }, [open, empty])
  const savedWidth = useApp((s) => s.settings.assistantWidth)
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const width = dragWidth ?? savedWidth
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  // Esc anywhere in the panel stops the reply, not only in the box.
  useEscapeStops(!!streamId, stop, panelRef)

  // The PDF viewer stands in for the document it's showing.
  const pageUrl = tab ? (tab.url.startsWith(PDF_PAGE_URL) ? effectiveUrl(tab.url) : tab.url) : ''
  const host = isHttpUrl(pageUrl) ? new URL(pageUrl).host : null
  const canRead = /^(https?|file):/.test(pageUrl)
  const siteOff = !!host && status.disabledHosts.includes(host)
  const sharing = includePage && canRead && !siteOff
  // Act on page stays on from tab to tab, but only a web page can be acted on: elsewhere a message is an ordinary one.
  const canAct = !!tab && isHttpUrl(tab.url) && !siteOff
  const agentMode = actOnPage && canAct
  // The chat was about another page than the one in front now.
  const aboutPage = turns.findLast((turn) => turn.role === 'assistant' && turn.pageTitle)?.pageTitle
  const movedOn = !streamId && sharing && !!tab?.title && !!aboutPage && tab.title !== aboutPage
  // Split view sends both halves, so the chip says so.
  const splitOn = useTabs((s) => splitPartner(s.activeId, s.splitIds) !== null)

  // Typing / lists skills; @ lists other open tabs to bring into the message.
  const pickerItems = useMemo((): PickerItem[] => {
    if (draft.startsWith('/')) {
      const query = draft.slice(1).toLowerCase()
      return status.skills
        .filter((skill) => skill.name.toLowerCase().includes(query))
        .map((skill) => ({
          id: skill.id,
          label: skill.name,
          run: () => {
            setDraft('')
            send(skill.prompt)
          }
        }))
    }
    const match = MENTION.exec(draft)
    if (!match) return []
    const query = (match[2] ?? '').toLowerCase()
    return allTabs
      .filter((t) => t.id !== tab?.id && !t.isSleeping && !mentions.includes(t.id) && /^(https?|file):/.test(t.url))
      .filter((t) => t.title.toLowerCase().includes(query) || t.url.toLowerCase().includes(query))
      .map((t) => ({
        id: String(t.id),
        label: t.title || t.url,
        run: () => {
          mention(t.id)
          setDraft(draft.replace(MENTION, '$1'))
        }
      }))
  }, [draft, status.skills, allTabs, tab?.id, mentions, send, mention])
  const pickerSelected = Math.min(pickerIndex, Math.max(0, pickerItems.length - 1))

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open, focusRequest])

  /** The conversation as last drawn, and whose it was: the panel opening, or a saved chat, draws it anew. */
  const drawn = useRef<{ log: HTMLDivElement; chatId: string | null } | null>(null)
  // Follow the reply as it streams, unless the person has scrolled up to read. Drawn anew, it starts at the newest message.
  useLayoutEffect(() => {
    const log = logRef.current
    if (!log || empty) {
      drawn.current = null
      return
    }
    const anew = log !== drawn.current?.log || chatId !== drawn.current.chatId
    if (anew || log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight
    drawn.current = { log, chatId }
  }, [turns, empty, chatId, open, chats])

  if (!open) return null

  const submit = () => {
    if ((!draft.trim() && !image) || streamId) return
    send(draft)
    setDraft('')
  }
  const ready = !!draft.trim() || !!image
  // A picture pasted or dropped into the box goes with the next message.
  const takePicture = (file: File) => void pictureData(file).then((picture) => picture && useAssistant.setState({ image: picture, agentMode: false }))
  const saved = turns.filter((turn) => turn.content && !turn.error).map(({ role, content, pageTitle, outputs, model }) => ({ role, content, ...(pageTitle ? { pageTitle } : {}), ...(outputs ? { outputs } : {}), ...(model ? { model } : {}) }))

  return (
    <aside ref={panelRef} aria-label="Assistant" className={SIDE_PANEL} style={{ width }}>
      <ResizeHandle
        label="Assistant width"
        edge="left"
        width={width}
        min={MIN_PANEL}
        max={MAX_PANEL}
        onWidth={setDragWidth}
        onCommit={(assistantWidth) => void window.scb.invoke('settings:set', { assistantWidth })}
        onDragging={setResizing}
      />
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {streamId && <div aria-hidden className="sc-generating absolute inset-x-0 top-0 h-0.5" />}
        <header className="flex h-12 shrink-0 items-center gap-0.5 pr-1.5 pl-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h2 className="shrink-0 text-md! leading-normal! tracking-normal!">Assistant</h2>
            {temporary && (
              // Said plainly for as long as it lasts, as on the assistant page.
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-ink-2" title="Temporary chat: not saved, and memory isn’t used. It’s gone when you start a new chat or close scTerra.">
                <MessageCircleDashed aria-hidden size={16} className="shrink-0" />
                <span className="truncate">Temporary</span>
              </span>
            )}
          </div>
          {/* Chat tools wait for a model to chat with; Open in a tab still leads to projects and saved chats. */}
          {status.ready && (
            <>
              {/* Before the first message only: a chat can't turn temporary once it's been kept. */}
              {turns.length === 0 && !chats && (
                <IconButton
                  size="sm"
                  label={temporary ? 'Keep this chat after all' : 'Temporary chat: not saved, memory off'}
                  aria-pressed={temporary}
                  onClick={() => {
                    setTemporary(!temporary)
                    inputRef.current?.focus()
                  }}
                >
                  <MessageCircleDashed size={16} />
                </IconButton>
              )}
              {/* An empty chat is a new one already, with nothing in it to save. */}
              {turns.length > 0 && (
                <IconButton
                  size="sm"
                  label="New chat"
                  onClick={() => {
                    reset()
                    // The button goes with the chat it cleared, so the keys move to the box.
                    inputRef.current?.focus()
                  }}
                >
                  <SquarePen size={16} />
                </IconButton>
              )}
              <IconButton size="sm" label="Saved chats" aria-pressed={!!chats} onClick={toggleChats}>
                <History size={16} />
              </IconButton>
              {turns.length > 0 && (
                <IconButton size="sm" label="Save chat as Markdown" disabled={saved.length === 0 || !!streamId} onClick={() => void window.scb.invoke('chats:export', saved)}>
                  <Download size={16} />
                </IconButton>
              )}
            </>
          )}
          {/* The whole assistant page has room for reports, projects and the chat list. */}
          <IconButton size="sm" label="Open in a tab" onClick={() => void window.scb.invoke('tabs:create', chatId && saved.length > 0 && !temporary ? `sc://assistant/?chat=${encodeURIComponent(chatId)}` : 'sc://assistant/')}>
            <Maximize2 size={16} />
          </IconButton>
          <IconButton size="sm" label="Close assistant" shortcut="Ctrl Shift A" onClick={close}>
            <X size={16} />
          </IconButton>
        </header>

        {!status.ready ? (
          <div className="flex flex-1 flex-col items-start justify-center gap-4 px-6 pb-[16vh]">
            <p>{status.hostedAvailable ? 'Use scTerra AI for free, with daily limits, or connect your own API key or local model.' : 'Connect an AI provider with your own API key, or a local model.'}</p>
            {status.hostedAvailable && <p className="text-sm text-ink-2">Your messages, and pages you share, go to our server and its AI provider.</p>}
            <div className="flex flex-wrap gap-2">
              {status.hostedAvailable && (
                <Button variant="primary" onClick={() => void window.scb.invoke('ai:enable-hosted')}>
                  Use scTerra AI
                </Button>
              )}
              <Button variant={status.hostedAvailable ? 'secondary' : 'primary'} onClick={() => void window.scb.invoke('ai:open-settings')}>
                {status.hostedAvailable ? 'Use my own key' : 'Set up AI'}
              </Button>
            </div>
          </div>
        ) : chats ? (
          <ChatList />
        ) : (
          <>
            <div className="relative flex min-h-0 flex-1 flex-col">
              <div ref={logRef} role="log" aria-label="Conversation" className="sc-scroll-quiet relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 py-3">
                {turns.length === 0 && (
                  <div className="flex flex-1 flex-col justify-end gap-5 pb-1">
                    <h2>{canRead && !siteOff ? 'What do you want to know about this page?' : 'What can I help with?'}</h2>
                    {temporary && <p className="-mt-3 text-sm text-ink-2">Temporary chat: not saved to your chats, and memory isn’t used or added to.</p>}
                    {canRead && !siteOff && tab && (
                      <section aria-label="This page" className="flex flex-col gap-2">
                        {/* The page the questions are about, so it's clear what gets read. */}
                        <div className="flex items-center gap-3">
                          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-sm bg-accent-soft text-sm font-semibold text-on-accent-soft uppercase">
                            {(tab.title || host || '?').trim().charAt(0)}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium">{tab.title || pageUrl}</span>
                            <span className="truncate text-sm text-ink-2">{host ?? 'This file'}</span>
                          </span>
                        </div>
                        <div className="flex flex-col items-start gap-1.5">
                          {(summarisePromptFor(tab.url) === VIDEO_SUMMARY_PROMPT ? [{ label: 'Summarise with key moments', prompt: VIDEO_SUMMARY_PROMPT }, ...PAGE_STARTERS.slice(1)] : PAGE_STARTERS).map(({ label, prompt }) => (
                            <Button
                              key={label}
                              size="sm"
                              onClick={() => {
                                setIncludePage(true)
                                send(prompt)
                              }}
                            >
                              {label}
                            </Button>
                          ))}
                        </div>
                      </section>
                    )}
                    {recent.length > 0 && (
                      <section aria-label="Recent chats" className="-mx-2 flex flex-col">
                        <PanelLabel>Recent chats</PanelLabel>
                        {recent.map((chat) => (
                          <button key={chat.id} type="button" onClick={() => useAssistant.getState().openChat(chat.id)} className={CHAT_ROW}>
                            <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                            <span className="shrink-0 text-xs text-ink-2">{when(chat.updatedAt)}</span>
                          </button>
                        ))}
                      </section>
                    )}
                  </div>
                )}
                {turns.map((turn, index) => (
                  <Fragment key={index}>
                    {summary && index === summary.upTo && (
                      <div role="separator" className="text-center text-sm text-ink-2">
                        Earlier messages summed up to make room
                      </div>
                    )}
                    <Message turn={turn} index={index} question={turn.role === 'assistant' ? (turns.slice(0, index).findLast((one) => one.role === 'user')?.content ?? null) : null} streaming={!!streamId && index === turns.length - 1} newest={index === turns.length - 1} />
                  </Fragment>
                ))}
              </div>
              <ScrollToEnd log={logRef} watch={turns} />
              <QuoteSelection
                log={logRef}
                onQuote={(quote) => {
                  setDraft((current) => (current.trim() ? `${current.trimEnd()}\n\n${quote}` : quote))
                  inputRef.current?.focus()
                }}
              />
            </div>

            <div className="flex shrink-0 flex-col gap-2 px-3 pt-1 pb-3">
              {pickerItems.length > 0 && <ComposerPicker items={pickerItems} selected={pickerSelected} />}
              {movedOn && tab && (
                // The next message reads the page in front now, not the one the chat was about: said, with a way to start afresh.
                <div className="flex items-center gap-2 px-1 text-sm text-ink-2">
                  <FileText aria-hidden size={16} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate" title={tab.title}>
                    Now on {tab.title}
                  </span>
                  <button type="button" onClick={reset} className="sc-link shrink-0">
                    New chat about it
                  </button>
                </div>
              )}
              {mentions.map((id) => {
                const mentioned = allTabs.find((t) => t.id === id)
                if (!mentioned) return null
                return (
                  <div key={id} className={cx(ATTACHED, 'min-h-9 max-w-full! pr-1 pl-2.5')}>
                    <AtSign aria-hidden size={16} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{mentioned.title || mentioned.url}</span>
                    <IconButton size="sm" label={`Remove ${mentioned.title}`} onClick={() => unmention(id)}>
                      <X size={14} />
                    </IconButton>
                  </div>
                )
              })}
              {approval && (
                <div role="alertdialog" aria-label="Approve this step" className={cx(CHAT_CARD, 'p-4!')}>
                  <div className="font-semibold [overflow-wrap:anywhere]">{approval.text}</div>
                  {approval.reason && <div className="sc-scroll-quiet max-h-40 overflow-y-auto text-sm whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{approval.reason}</div>}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" onClick={() => answerApproval(true)}>
                      Allow
                    </Button>
                    {approval.always && (
                      <Button size="sm" title="From now on, on this computer. Take it back in Settings, under AI." onClick={() => answerApproval(true, true)}>
                        {approval.always}
                      </Button>
                    )}
                    <Button size="sm" onClick={() => answerApproval(false)}>
                      Decline
                    </Button>
                  </div>
                </div>
              )}
              {image && (
                <div className={cx(ATTACHED, 'max-w-full! p-1')}>
                  <img src={image} alt="" draggable={false} className="size-10 shrink-0 rounded-xs object-cover" />
                  <span className="min-w-0 flex-1 truncate">Picture to ask about</span>
                  <IconButton size="sm" label="Remove picture" onClick={clearImage}>
                    <X size={14} />
                  </IconButton>
                </div>
              )}
              {selection && (
                <div className={cx(ATTACHED, 'min-h-9 max-w-full! pr-1 pl-2.5')}>
                  <Quote aria-hidden size={16} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{selection}</span>
                  <IconButton size="sm" label="Remove selection" onClick={clearSelection}>
                    <X size={14} />
                  </IconButton>
                </div>
              )}
              <div
                className={BOX}
                onDragOver={(e) => {
                  if ([...e.dataTransfer.items].some((item) => item.kind === 'file' && item.type.startsWith('image/'))) e.preventDefault()
                }}
                onDrop={(e) => {
                  const file = pictureFile(e)
                  if (!file) return
                  e.preventDefault()
                  takePicture(file)
                }}
              >
                <textarea
                  ref={inputRef}
                  rows={2}
                  value={draft}
                  aria-label="Message the assistant"
                  placeholder={agentMode ? 'What should it do on this page?' : image ? 'Ask about this picture' : 'Ask anything, / for skills, @ for tabs'}
                  onChange={(e) => {
                    setDraft(e.target.value)
                    setPickerIndex(0)
                  }}
                  onPaste={(e) => {
                    const file = pictureFile(e)
                    if (!file) return pasteCleanly(e)
                    e.preventDefault()
                    takePicture(file)
                  }}
                  onKeyDown={(e) => {
                    if (isComposing(e)) return
                    if (pickerItems.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                      e.preventDefault()
                      const step = e.key === 'ArrowDown' ? 1 : -1
                      setPickerIndex((pickerSelected + step + pickerItems.length) % pickerItems.length)
                    } else if (pickerItems.length > 0 && (e.key === 'Enter' || e.key === 'Tab')) {
                      e.preventDefault()
                      pickerItems[pickerSelected]?.run()
                    } else if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      submit()
                    } else if (e.key === 'ArrowUp' && !draft && !streamId && !image) {
                      // As on the assistant page: ↑ in an empty box brings the last message back to change and send again.
                      const text = useAssistant.getState().editLast()
                      if (text !== null) {
                        e.preventDefault()
                        setDraft(text)
                      }
                    } else if (e.key === 'Escape' && streamId) {
                      // Esc in the box stops the reply that's coming in.
                      e.preventDefault()
                      stop()
                    }
                  }}
                  className={cx(BOX_TEXT, 'max-h-40 min-h-15 px-3.5! pt-2.5! select-text')}
                />
                {/* At the panel's usual width the three chips and the buttons don't all fit: Web keeps only its globe and Act on page says Act, so This page isn't cut to "This …". */}
                <div className="@container flex items-center gap-0.5 p-1.5">
                  {canRead && !siteOff && (
                    <Chip size="sm" on={sharing} title={sharing ? `Page text is sent to ${status.providerName}. Press to leave it out.` : 'Page text is not sent. Press to send it with your message.'} onClick={() => setIncludePage(!includePage)} className="min-w-0 shrink!" aria-label={`${splitOn ? 'Both pages' : tab?.title || 'This page'}: page text ${sharing ? 'goes with your message' : 'stays here'}`}>
                      {splitOn ? <Columns2 aria-hidden size={14} className="shrink-0" /> : <FileText aria-hidden size={14} className="shrink-0" />}
                      <span className="truncate">{splitOn ? 'Both pages' : 'This page'}</span>
                    </Chip>
                  )}
                  {canAct && (
                    <Chip size="sm" on={agentMode} title="Lets the assistant act on this page. You approve every step." onClick={() => setAgentMode(!actOnPage)}>
                      <Hand aria-hidden size={14} />
                      {/* "Act" alone at the usual width, so This page isn't cut short beside the Send button. */}
                      <span>
                        Act<span className="@max-[380px]:sr-only"> on page</span>
                      </span>
                    </Chip>
                  )}
                  {!agentMode && (
                    <Chip size="sm" on={webSearch} title={webSearch ? 'Searches DuckDuckGo for each message and sends the top results to the model' : 'Search the web for each message'} onClick={() => setWebSearch(!webSearch)}>
                      <Globe aria-hidden size={14} />
                      <span className="@max-[350px]:sr-only">Web</span>
                    </Chip>
                  )}
                  <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-0.5">
                    {voiceInput && !agentMode && (
                      <VoiceButton
                        onError={setVoiceError}
                        onText={(words) => {
                          setVoiceError(null)
                          setDraft((current) => (current.trim() ? `${current.trimEnd()} ${words}` : words))
                          inputRef.current?.focus()
                        }}
                      />
                    )}
                    {!agentMode && (
                      <IconButton
                        size="sm"
                        label={`Reply style: ${style?.name ?? 'Normal'}${effort ? `. Thinking: ${CODER_EFFORTS.find((level) => level.id === effort)?.label ?? effort}` : ''}`}
                        className={replyStyle === 'normal' && !effort ? undefined : 'bg-accent-soft! text-on-accent-soft!'}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect()
                          void window.scb.invoke('ai:style-menu', rect.left, rect.top)
                        }}
                      >
                        <PenLine size={16} />
                      </IconButton>
                    )}
                    {streamId ? (
                      <Button size="sm" title="Stop (Esc)" onClick={stop} className={cx(ON_BOX, 'ml-0.5')}>
                        <Square aria-hidden size={11} className="fill-current" />
                        Stop
                      </Button>
                    ) : (
                      <Button size="sm" variant="primary" title="Send (Enter)" disabled={!ready} onClick={submit} className="ml-0.5">
                        Send
                      </Button>
                    )}
                  </div>
                </div>
              </div>
              {voiceError && (
                <p role="alert" className="px-1 text-sm text-danger">
                  {voiceError}
                </p>
              )}
              <div className="flex min-w-0 items-center gap-2 text-xs text-ink-2">
                {status.model && (
                  <button type="button" title="The model it uses. Change it in AI setup." onClick={() => void window.scb.invoke('ai:open-settings')} className="min-w-0 truncate rounded-xs px-1 hover:text-ink">
                    {status.model}
                  </button>
                )}
                {statusLine && <StatusLine />}
                <span className="flex-1" />
                {host && (
                  <button type="button" onClick={() => void window.scb.invoke('ai:set-site', host, !siteOff)} className="shrink-0 rounded-xs px-1 hover:text-ink">
                    {siteOff ? 'Allow AI on this site' : 'Off for this site'}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  )
}
