import { create } from 'zustand'
import { isCompactCommand, isHttpUrl, withSummary, MAX_CHAT_IMAGES, MAX_TWEAK_REQUEST, tweakCommand, conversationReports, REPAIR_PROMPT, settleReply, MAX_MENTIONED_TABS, MAX_SAVED_THINKING, reviseReportPrompt, shownMessage, takeBack, type AiStatus, type AssistantEvent, type AssistantPrompt, type ChatSummary, type Report, type RetryNotice, type SavedTurn } from '@scbrowser/shared'
import { useTabs } from './tabs'
import { useApp } from './app'
import { CHAT_NOT_SAVED, SEND_FAILED, STOP_NOTES } from '../shared/stopNotes'
import { caughtUp, knownChat, type KnownChat } from '../shared/savedChat'

/** In split view the page being read is both halves, so the other one goes along with the active one. */
export function splitPartner(activeId: number | null, splitIds: number[]): number | null {
  if (activeId === null || splitIds.length !== 2 || !splitIds.includes(activeId)) return null
  return splitIds.find((id) => id !== activeId) ?? null
}

function withSplitPartner(mentions: number[], activeId: number | null): number[] {
  const partner = splitPartner(activeId, useTabs.getState().splitIds)
  if (partner === null || mentions.includes(partner)) return mentions
  return [partner, ...mentions].slice(0, MAX_MENTIONED_TABS)
}

export interface Turn extends SavedTurn {
  error?: string
  /** The error was the AI service being unreachable, which a VPN may fix. */
  network?: boolean
  /** Agent mode: what it has done so far. */
  steps?: string[]
  /** Tokens this reply has used so far, for the plan's meter. Not saved. */
  tokens?: number
  /** Why the reply ended early, in words. */
  note?: string
  /** A picture the person sent with this message. Kept for the conversation, not saved with the chat. */
  image?: string
  /** What the person did with the reply's offer to remember something. */
  remembered?: 'kept' | 'dismissed' | 'full'
  /** Said once above this reply: that the assistant may use apps. Not saved. */
  notice?: 'apps'
  /** The model couldn't answer and is asked again shortly (1.2.2). */
  retrying?: RetryNotice
}

/** This chat's tokens so far, for the status line. `context` is how much the last request carried. */
export interface ChatUsage {
  input: number
  output: number
  /** US dollars, where every request's price was known; null once one wasn't. */
  cost: number | null
  context: number
}

const NO_USAGE: ChatUsage = { input: 0, output: 0, cost: 0, context: 0 }

/** What's asked when a picture is sent with no words. */
export const IMAGE_QUESTION = 'What does this picture show?'

interface AssistantStore {
  open: boolean
  /** scTerra's own assistant is in the panel until it closes, though a chat site was picked for it: a question was asked of it. */
  ownForNow: boolean
  status: AiStatus
  turns: Turn[]
  /** Set once the conversation has been saved or reopened. */
  chatId: string | null
  chats: ChatSummary[] | null
  /** The report shown beside the panel. */
  report: Report | null
  streamId: string | null
  includePage: boolean
  /** Searches the web for each message first. Stays on until turned off. */
  webSearch: boolean
  selection: string | null
  /** A picture going with the next message, like an image from the page. */
  image: string | null
  /** Other tabs @-mentioned for the next message. */
  mentions: number[]
  /** Messages become goals for the agent to carry out in this tab. */
  agentMode: boolean
  /** A temporary chat, as on the assistant page: not saved, and memory is neither used nor added to. Chosen before the first message. */
  temporary: boolean
  setTemporary: (temporary: boolean) => void
  approval: { id: string; text: string; reason: string; always?: string } | null
  /** Bumped to pull focus into the composer. */
  focusRequest: number
  usage: ChatUsage
  /** Older messages summed up by /compact: the summary goes in their place, up to `upTo`. */
  summary: { text: string; upTo: number } | null
  compacting: boolean
  /** Sums up the chat so far, for /compact. */
  compact: () => void
  /** Keeps or turns down a reply's offer to remember something. */
  settleRemember: (index: number, keep: boolean, text: string) => void
  toggle: () => void
  showReport: (report: Report | null) => void
  /** Asks for a new draft of the open report. It only needs the conversation, not the page. */
  reviseReport: (change: string) => void
  close: () => void
  setIncludePage: (includePage: boolean) => void
  setWebSearch: (webSearch: boolean) => void
  clearSelection: () => void
  clearImage: () => void
  setAgentMode: (agentMode: boolean) => void
  answerApproval: (allow: boolean, always?: boolean) => void
  mention: (id: number) => void
  unmention: (id: number) => void
  reset: () => void
  toggleChats: () => void
  openChat: (id: string) => void
  deleteChat: (id: string) => void
  send: (text: string) => void
  /** Sends a message that needs only the conversation, not the page or the agent: a change, a continuation. */
  sendPlain: (text: string) => void
  /** Answers questions the last reply asked: as an ordinary message with the page, never as an agent goal. */
  answer: (text: string) => void
  /** Sends the last message again, after a failure. */
  retry: () => void
  /** Takes the last message back out of the chat, with the reply to it, to change and send again. Returns its words. */
  editLast: () => string | null
  stop: () => void
  applyPrompt: (prompt: AssistantPrompt) => void
}

/** What was said, as the model reads it. */
const isSaid = (turn: Turn) => !!turn.content && !turn.error
/** What stays in the chat: also a reply from the assistant page that changed files and said nothing, which holds their Undo. */
const isKept = (turn: Turn) => isSaid(turn) || !!turn.outputs

export const useAssistant = create<AssistantStore>((set, get) => ({
  open: false,
  ownForNow: false,
  status: { ready: false, model: null, providerName: null, disabledHosts: [], hostedAvailable: false, skills: [], vision: null },
  turns: [],
  chatId: null,
  chats: null,
  report: null,
  streamId: null,
  includePage: true,
  webSearch: false,
  selection: null,
  image: null,
  mentions: [],
  agentMode: false,
  temporary: false,
  approval: null,
  focusRequest: 0,
  usage: NO_USAGE,
  summary: null,
  compacting: false,

  toggle: () => set((s) => ({ open: !s.open, ownForNow: false, report: s.open ? null : s.report, focusRequest: s.focusRequest + 1 })),
  close: () => set({ open: false, ownForNow: false, report: null }),
  showReport: (report) => set({ report }),
  reviseReport: (change) => {
    const { report, sendPlain } = get()
    if (report) sendPlain(reviseReportPrompt(report.title, change))
  },
  sendPlain: (text) => {
    const { includePage, agentMode, send } = get()
    set({ includePage: false, agentMode: false })
    send(text)
    set({ includePage, agentMode })
  },
  answer: (text) => {
    const { agentMode, send } = get()
    set({ agentMode: false })
    send(text)
    set({ agentMode })
  },
  setIncludePage: (includePage) => set({ includePage }),
  // Once a message has gone, the chat has been kept (or not) and can't change its mind.
  setTemporary: (temporary) => set((s) => (s.turns.length === 0 ? { temporary } : s)),
  setWebSearch: (webSearch) => set({ webSearch }),
  clearSelection: () => set({ selection: null }),
  clearImage: () => set({ image: null }),
  setAgentMode: (agentMode) => set({ agentMode }),
  answerApproval: (allow, always = false) => {
    const { approval } = get()
    if (!approval) return
    set({ approval: null })
    void window.scb.invoke('ai:agent-answer', approval.id, allow, always)
  },
  mention: (id) => set((s) => (s.mentions.length < MAX_MENTIONED_TABS && !s.mentions.includes(id) ? { mentions: [...s.mentions, id] } : s)),
  unmention: (id) => set((s) => ({ mentions: s.mentions.filter((m) => m !== id) })),
  reset: () => {
    get().stop()
    // A step waiting for approval, tabs brought in and a summing-up under way all belonged to the chat that's gone.
    set({ turns: [], chatId: null, chats: null, report: null, selection: null, image: null, includePage: true, streamId: null, usage: NO_USAGE, summary: null, temporary: false, approval: null, mentions: [], compacting: false })
  },

  compact: () => {
    const { turns, streamId, compacting } = get()
    if (streamId || compacting) return
    const kept = turns.filter(isSaid)
    const note = (content: string) => set((s) => ({ turns: [...s.turns, { role: 'assistant', content: '', note: content }] }))
    // The last exchange stays as it is, so the chat carries on naturally.
    const upTo = kept.length - 2
    if (upTo < 2) return note('There’s too little in this chat to sum up yet.')
    const shown = turns.filter(isKept)
    set({ compacting: true, turns: shown })
    // A summary that comes back after the chat was changed, left or started again belongs to nothing.
    const still = () => get().compacting && get().turns.length >= shown.length && get().turns.includes(kept[upTo]!)
    void window.scb.invoke('ai:compact', kept.slice(0, upTo).map(({ role, content }) => ({ role, content }))).then(
      (text) => {
        if (!still()) return
        set((s) => ({ compacting: false, summary: { text, upTo }, usage: { ...s.usage, context: Math.round((text.length + kept.slice(upTo).reduce((sum, turn) => sum + turn.content.length, 0)) / 4) } }))
      },
      (error: Error) => {
        if (!still()) return
        set({ compacting: false })
        note(`Couldn’t sum up the chat: ${error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
      }
    )
  },

  settleRemember: (index, keep, text) => {
    const settle = (remembered: Turn['remembered']) => set((s) => ({ turns: s.turns.map((turn, at) => (at === index ? { ...turn, remembered } : turn)) }))
    if (keep) void window.scb.invoke('memory:add', text).then((note) => settle(note ? 'kept' : 'full'))
    else settle('dismissed')
  },

  toggleChats: () => {
    if (get().chats) set({ chats: null })
    else void window.scb.invoke('chats:list').then((chats) => set({ chats }))
  },

  openChat: (id) => {
    get().stop()
    void window.scb.invoke('chats:get', id).then((chat) => {
      if (!chat) return
      known = knownChat(chat.id, chat.turns)
      set({ turns: chat.turns, chatId: chat.id, chats: null, report: null, streamId: null, selection: null, usage: NO_USAGE, summary: null, temporary: false, approval: null, mentions: [], compacting: false })
    })
  },

  deleteChat: (id) => {
    // A reply still coming in to the chat being deleted is stopped, or the panel would wait for it for good.
    if (get().chatId === id) get().stop()
    void window.scb.invoke('chats:delete', id)
    set((s) => ({
      chats: s.chats?.filter((chat) => chat.id !== id) ?? null,
      ...(s.chatId === id ? { chatId: null, turns: [], report: null, streamId: null, approval: null, summary: null, usage: NO_USAGE } : {})
    }))
  },

  send: (text) => {
    const { streamId, status, includePage, selection, turns, chatId, mentions, agentMode, webSearch, image, summary } = get()
    if (isCompactCommand(text) && !image) return get().compact()
    // "/tweak hide the sidebar" changes how the open site looks, rather than starting a reply.
    const tweak = tweakCommand(text)
    const tweakTab = useTabs.getState().activeId
    if (tweak !== null && !streamId && tweakTab !== null) {
      const before: Turn[] = [...turns.filter(isKept), { role: 'user', content: text.trim() }]
      const working = crypto.randomUUID()
      set({ turns: [...before, { role: 'assistant', content: '' }], streamId: working, chatId: chatId ?? crypto.randomUUID(), chats: null })
      void window.scb
        .invoke('site:tweak', tweakTab, tweak.slice(0, MAX_TWEAK_REQUEST))
        .catch(() => "Couldn't change this site. Try again.")
        .then((reply) => {
          if (get().streamId !== working) return
          set({ turns: [...before, { role: 'assistant', content: reply }], streamId: null })
        })
      return
    }
    const words = text.trim() || (image ? IMAGE_QUESTION : '')
    if (streamId || !status.ready || !words) return
    const id = crypto.randomUUID()
    const sent: Turn[] = [...turns.filter(isKept), { role: 'user', content: words, ...(image ? { image } : {}) }]
    // The reply keeps the model it came from, shown faintly under it and in the export.
    set({ turns: [...sent, { role: 'assistant', content: '', ...(status.model ? { model: status.model } : {}) }], streamId: id, selection: null, image: null, chatId: chatId ?? crypto.randomUUID(), chats: null, mentions: [] })
    const tabId = useTabs.getState().activeId
    const effort = useApp.getState().settings.assistantEffort
    // Left on from another tab, Act on page doesn't reach scTerra's own pages, files or sites kept away from AI.
    const pageUrl = useTabs.getState().tabs.find((tab) => tab.id === tabId)?.url ?? ''
    if (agentMode && tabId !== null && !image && isHttpUrl(pageUrl) && !status.disabledHosts.includes(new URL(pageUrl).host)) {
      void window.scb.invoke('ai:agent-start', id, text.trim(), tabId).catch(() => onEvent({ type: 'error', streamId: id, message: SEND_FAILED }))
      return
    }
    void window.scb.invoke('ai:send', id, {
      messages: withSummary(withPictures(sent.filter(isSaid)), summary),
      tabId,
      includePage,
      extraTabIds: withSplitPartner(mentions, includePage ? tabId : null),
      selection,
      webSearch,
      notices: true,
      ...(get().temporary ? { temporary: true } : {}),
      // The thinking level is the assistant page's, picked here from the reply style menu.
      ...(effort ? { effort } : {})
    }).catch(() => onEvent({ type: 'error', streamId: id, message: SEND_FAILED }))
  },

  retry: () => {
    const { turns, streamId } = get()
    if (streamId) return
    const lastUser = turns.findLastIndex((turn) => turn.role === 'user')
    if (lastUser === -1) return
    const { content: text, image } = turns[lastUser]!
    set({ turns: turns.slice(0, lastUser), ...(image ? { image } : {}) })
    get().send(text)
  },

  editLast: () => {
    const { turns, streamId, summary } = get()
    const last = turns.findLastIndex((turn) => turn.role === 'user')
    if (streamId || last === -1) return null
    const { content, image } = turns[last]!
    const kept = turns.slice(0, last)
    set({ turns: kept, summary: summary && kept.filter((turn) => turn.content && !turn.error).length >= summary.upTo ? summary : null, ...(image ? { image } : {}) })
    return shownMessage(content)
  },

  stop: () => {
    const { streamId } = get()
    if (streamId) void window.scb.invoke('ai:cancel', streamId)
  },

  applyPrompt: (prompt) => {
    const { text, selection, includePage, image } = prompt
    set((s) => ({ open: true, ownForNow: true, selection, includePage, focusRequest: s.focusRequest + 1, ...(image ? { image, agentMode: false } : {}) }))
    if (!text) return
    // Always a question: left on, Act on page would make "Explain this" a goal for the agent, which never sees the selection.
    const { streamId, chatId } = get()
    if (!streamId) return get().answer(text)
    // A reply is still coming in. This is asked right after it, unless the person has gone to another chat by then.
    const stopWaiting = useAssistant.subscribe((s) => {
      if (s.streamId && s.chatId === chatId) return
      stopWaiting()
      setTimeout(() => get().chatId === chatId && get().applyPrompt(prompt))
    })
  }
}))

/** Pictures go with every message of a chat, so a follow-up question can still see them; only the newest few fit. */
function withPictures(turns: Turn[]) {
  const pictured = turns.flatMap((turn, index) => (turn.image ? [index] : [])).slice(-MAX_CHAT_IMAGES)
  return turns.map(({ role, content, image }, index) => ({ role, content, ...(image && pictured.includes(index) ? { images: [image] } : {}) }))
}

/** The open chat as last saved or read here. */
let known: KnownChat | null = null

/** Takes on what was said in the same chat in a tab since, or the next save from here would drop it. */
async function catchUp() {
  const idle = () => {
    const { chatId, streamId, compacting } = useAssistant.getState()
    return !streamId && !compacting && chatId !== null && chatId === known?.id
  }
  if (!idle()) return
  const chat = await window.scb.invoke('chats:get', known!.id)
  if (!chat || !idle() || chat.id !== known!.id) return
  const saved = knownChat(chat.id, chat.turns)
  if (saved.turns === known!.turns) return
  known = saved
  useAssistant.setState((s) => ({ turns: caughtUp(s.turns, chat.turns), summary: null }))
}

function saveChat() {
  const { chatId, turns, temporary } = useAssistant.getState()
  if (temporary) return
  const saved = turns
    .filter(isKept)
    // A chat begun on the assistant page keeps what the page saved with it (its reasoning, photo count and folder changes, for Undo).
    .map(({ role, content, pageTitle, source, truncated, sources, plan, thinking, pictures, outputs, image, model }) => ({
      role,
      content,
      ...(model ? { model } : {}),
      ...(sources === undefined ? {} : { sources }),
      ...(plan === undefined ? {} : { plan }),
      ...(thinking?.trim() ? { thinking: thinking.slice(0, MAX_SAVED_THINKING) } : {}),
      ...(pictures !== undefined ? { pictures } : image ? { pictures: 1 } : {}),
      ...(outputs === undefined ? {} : { outputs }),
      ...(pageTitle === undefined ? {} : { pageTitle }),
      ...(source === undefined ? {} : { source }),
      ...(truncated === undefined ? {} : { truncated })
    }))
  if (chatId && saved.length > 0)
    void window.scb.invoke('chats:save', chatId, saved).then(
      () => (known = knownChat(chatId, saved)),
      () =>
        // Said under the newest reply, so a chat that stopped saving doesn't go unnoticed.
        useAssistant.setState((s) => ({ turns: s.turns.map((turn, index) => (index === s.turns.length - 1 && turn.role === 'assistant' && !turn.note ? { ...turn, note: CHAT_NOT_SAVED } : turn)) }))
    )
}

function onEvent(event: AssistantEvent) {
  const { streamId, turns } = useAssistant.getState()
  if (event.streamId !== streamId) return
  const newest = turns.at(-1)
  if (!newest) {
    // Nothing left to show it in (the chat was cleared): the reply is over all the same.
    if (event.type === 'done' || event.type === 'error') useAssistant.setState({ streamId: null, approval: null })
    return
  }
  // Anything after it was asked again means it got through, or gave up.
  const last = { ...newest, retrying: undefined }
  const update = (patch: Partial<Turn>) => turns.slice(0, -1).concat({ ...last, ...patch })

  if (event.type === 'text') {
    useAssistant.setState({ turns: update({ content: last.content + event.text }) })
  } else if (event.type === 'retrying') {
    useAssistant.setState({ turns: update({ retrying: { why: event.why, seconds: event.seconds } }) })
  } else if (event.type === 'restart') {
    useAssistant.setState({ turns: update({ content: takeBack(last.content, event.dropText), thinking: takeBack(last.thinking ?? '', event.dropReasoning) }) })
  } else if (event.type === 'reasoning') {
    useAssistant.setState({ turns: update({ thinking: (last.thinking ?? '') + event.text }) })
  } else if (event.type === 'context') {
    useAssistant.setState({ turns: update({ pageTitle: event.title, truncated: event.truncated, source: event.source, ...(event.sources ? { sources: event.sources } : {}) }) })
  } else if (event.type === 'error') {
    useAssistant.setState({ turns: update({ error: event.message, network: !!event.network }), streamId: null, approval: null })
  } else if (event.type === 'step') {
    useAssistant.setState({ turns: update({ steps: [...(last.steps ?? []), event.text] }) })
  } else if (event.type === 'plan') {
    useAssistant.setState({ turns: update({ plan: event.steps }) })
  } else if (event.type === 'approval') {
    useAssistant.setState({ approval: { id: event.approvalId, text: event.text, reason: event.reason, always: event.always } })
  } else if (event.type === 'usage') {
    const { usage } = useAssistant.getState()
    useAssistant.setState({ turns: update({ tokens: (last.tokens ?? 0) + event.inputTokens + event.outputTokens }), usage: { input: usage.input + event.inputTokens, output: usage.output + event.outputTokens, cost: usage.cost === null || event.cost === null ? null : usage.cost + event.cost, context: event.inputTokens + event.outputTokens } })
  } else if (event.type === 'notice') {
    useAssistant.setState({ turns: update({ notice: event.notice }) })
  } else if (event.type === 'done') {
    // A folder's outputs are the assistant page's: the side panel never hands over a folder.
    const note = event.stopReason ? STOP_NOTES[event.stopReason] : undefined
    // A continued reply joins the one it carried on, and a report asked for again replaces the unreadable one.
    const settled = settleReply(update({}))
    const finished = settled.turns.map((turn, index) => (index === settled.turns.length - 1 ? { ...turn, note } : turn))
    // A new draft takes over from the one being read.
    const { report } = useAssistant.getState()
    const draft = report ? conversationReports(finished).at(-1) : undefined
    useAssistant.setState({ turns: finished, streamId: null, approval: null, ...(draft ? { report: draft } : {}) })
    saveChat()
    // One more try, by itself, for a report that came back unreadable. It needs only the conversation.
    if (settled.repair && !note) useAssistant.getState().sendPlain(REPAIR_PROMPT)
  }
}

/** Subscribes the store to main-process events. Call once at startup. */
export function connectAssistant(): () => void {
  const { toggle, applyPrompt } = useAssistant.getState()
  const setStatus = (status: AiStatus) => useAssistant.setState({ status })
  void window.scb.invoke('ai:status').then(setStatus)
  // Back from a tab, where this chat may have gone on.
  const back = () => void catchUp()
  window.addEventListener('focus', back)
  const unsubscribers = [
    () => window.removeEventListener('focus', back),
    useTabs.subscribe((now, before) => now.activeId !== before.activeId && back()),
    window.scb.on('ai:changed', setStatus),
    window.scb.on('ai:event', onEvent),
    window.scb.on('ui:assistant-toggle', toggle),
    window.scb.on('ui:assistant-prompt', applyPrompt)
  ]
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
}
