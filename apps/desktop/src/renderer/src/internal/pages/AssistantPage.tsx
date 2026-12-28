import { Check, FileText, FolderClosed, FolderOpen, GitBranch, MessageCircleDashed, Pencil, Globe, ImagePlus, Layers, LayoutTemplate, PanelLeft, Plus, Square, SquareTerminal, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, Chip, cx, IconButton, Menu, MenuItem, MenuSeparator } from '@scbrowser/ui'
import { MEMORY_FULL, chatFileName, chatMarkdown, codeHandoffTask, isCompactCommand, noteMarkdown, splitRemember, withSummary, CONTINUE_PROMPT, REPAIR_PROMPT, settleReply, splitReply, stitchReply, presetById, reportMarkdown, templateFrom, replaceReport, repliesReports, type ReportThemeId, rememberCommand, MAX_MENTIONED_TABS, MAX_CHAT_IMAGES, MAX_SAVED_THINKING, newestPictures, type ChatPermission, type CoderEffort, conversationFiles, isCodeChat, presetPrompt, REPORT_PRESETS, reportVersions, reviseFilePrompt, reviseReportPrompt, shownMessage, type AiStatus, type AssistantEvent, type ChatSummary, type FileVersion, type ProjectSummary, type Report, type ReportPreset, type SavedTurn, type CoworkFolder, type CoworkPick, type ModelRef, type AttachedDocument, chatTitle, DOCUMENT_ACCEPT, documentsOf, isDocumentName, MAX_ATTACHED_DOCUMENTS, withDocuments, LONG_PASTE_CHARS, PASTED_TEXT_NAME, estimateTokens, visionGuess, MAX_DOCUMENT_CHARS, contextWindowFor, shortCount, retryText, takeBack, type RetryNotice, asWritten } from '@scbrowser/shared'
import { markdownBody } from '../../shared/printPdf'
import { CopyReply, latestReport, RememberOffer, ReplyContent, ReplyError, SaveNoteReply, SpeakReply, Thinking, type OpenSource } from '../../shared/ReplyContent'
import { ASKED, ATTACHED, BOX, BOX_FOOT, BOX_GAP, BOX_TEXT, LOG, ON_BOX, REPLY, SAID, UNDER_MESSAGE } from '../../shared/chatLook'
import { QuoteSelection } from '../../shared/QuoteSelection'
import { CHAT_NOT_SAVED, CUT_OFF, SEND_FAILED, STOP_NOTES } from '../../shared/stopNotes'
import { ReportPane, type QuizMemory, type SaveReport } from '../../shared/ReportPane'
import { CodePane, type PreviewFile, type SaveFile } from '../../shared/CodePane'
import { PresetChip, PresetGallery } from '../../shared/PresetGallery'
import { PickedTabs, TabPicker, type PickableTab } from '../../shared/TabPicker'
import { PlanCard } from '../../shared/PlanCard'
import { OutputsCard, type OutputsActions } from '../../shared/OutputsCard'
import { AppsNotice, APPS_SETTING_ADDRESS } from '../../shared/AppsNotice'
import { newestFile } from '../../state/files'
import { followEnd, saidIn, type DrawnLog } from '../../shared/followEnd'
import { markFound } from '../../shared/markFound'
import { api } from '../api'
import { CodeWorkspace } from '../code/CodeWorkspace'
import { CodeSessions } from '../code/CodeSessions'
import { SessionsBoard } from '../code/SessionsBoard'
import { AiNetworkHelp } from '../../shared/AiNetworkHelp'
import { ChatStart, greeting } from './ChatStart'
import { AiCaveat, ApprovalCard, ChatTitle, FullAutoStrip, ModelPicker, PermissionPicker, RetryMenu, ScrollToEnd, SidebarHead, ThinkingPicker, ToolSteps, ViewSwitch, type View } from './AssistantParts'
import { PhotoStrip, readPhoto, SentPhotos } from '../../shared/ChatPhotos'
import { DocumentStrip, SentDocuments } from '../../shared/ChatDocuments'
import { ReasoningBlock } from '../code/CodeParts'
import { SentText } from '../../shared/SentText'
import { useEscapeStops } from '../../shared/useEscapeStops'
import { ChatSidebar, type AssistantSection } from './ChatSidebar'
import { ProjectsView } from './ProjectsView'
import { ArtifactsView } from './ArtifactsView'
import { pasteCleanly } from '../../shared/pasteCleanly'
import { isComposing } from '../../shared/composing'
import { caughtUp, knownChat, type KnownChat } from '../../shared/savedChat'

interface Turn extends SavedTurn {
  /** Tools it used for this reply, in words: searches, pages read, MCP tools. */
  steps?: string[]
  error?: string
  network?: boolean
  /** Why the reply ended early, in words. */
  note?: string
  /** Tokens this reply has used so far, for the plan's meter. Not saved. */
  tokens?: number
  /** Said once above this reply: that the assistant may use apps. Not saved. */
  notice?: 'apps'
  /** The model couldn't answer and is asked again shortly (1.2.2). */
  retrying?: RetryNotice
  /** The model picked for this reply alone with Try again (1.1.7), which Continue and a repair keep. Not saved. */
  via?: ModelRef
}

/** From here the box says how big the message is. */
const BIG_MESSAGE_TOKENS = 2_000

/** A reply that changed files is kept even if it failed or stopped before saying anything, so its Undo isn't lost. */
const isKept = (turn: Turn) => (!!turn.content && !turn.error) || !!turn.outputs

const toSave = (turns: Turn[]) =>
  turns
    .filter(isKept)
    // A chat begun in the side panel keeps what the panel saved with it: the page each reply read.
    .map(({ role, content, pageTitle, source, truncated, sources, plan, thinking, images, pictures, outputs, model }) => {
      const photos = images?.length ?? pictures ?? 0
      return {
        role,
        content,
        ...(model ? { model } : {}),
        ...(pageTitle === undefined ? {} : { pageTitle }),
        ...(source === undefined ? {} : { source }),
        ...(truncated === undefined ? {} : { truncated }),
        ...(sources ? { sources } : {}),
        ...(plan ? { plan } : {}),
        ...(outputs ? { outputs } : {}),
        ...(thinking?.trim() ? { thinking: thinking.slice(0, MAX_SAVED_THINKING) } : {}),
        // Photos are too big to keep with every chat; only how many there were is saved.
        ...(photos ? { pictures: Math.min(photos, MAX_CHAT_IMAGES) } : {})
      }
    })

/** Asked about photos with no words, the question is this. */
const PHOTO_QUESTION = 'What’s in this photo?'
/** And about documents with no words. */
const DOCUMENT_QUESTION = 'Summarise this document in a few short points.'
const DOCUMENTS_QUESTION = 'Summarise these documents in a few short points each.'

/**
 * A /compact summary stands in for the first `upTo` messages sent, so it only holds while they're all
 * still there. Once an edit cuts into them it would also swallow the message sent next.
 */
export const keptSummary = (turns: Turn[], summary: { text: string; upTo: number } | null) => (summary && turns.filter((t) => t.content && !t.error).length >= summary.upTo ? summary : null)


/** `/code fix the failing test` in the chat box hands the task to Terra Code. */
export function codeCommand(text: string): string | null {
  const match = /^\/code(?:\s+([\s\S]*))?$/i.exec(text.trim())
  return match ? (match[1] ?? '').trim() : null
}

const openLink = (href: string) => void api().invoke('browser:open', href)
const loadTabs = () => api().invoke('tabs:research-list')
const openSource: OpenSource = (source, target) => void api().invoke('ai:open-source', { tabId: source.tabId, url: source.url }, target)

const saveReport: SaveReport = (title, format, content) => api().invoke('report:save', title, format, content)
const quizMemory: QuizMemory = {
  load: (keys) => api().invoke('quiz:progress', keys),
  record: (key, knew) => api().invoke('quiz:record', key, knew)
}
const loadHighlights = () => api().invoke('highlights:list').then((list) => list.map(({ text, title, url }) => ({ text, title, url })))
const loadNotes = (report: Report) => api().invoke('report:notes', JSON.stringify(report))
const askReport = (report: Report) => (question: string) => api().invoke('ai:ask-report', reportMarkdown(report), question)
const previewFile: PreviewFile = (name, content) => api().invoke('files:preview', name, content)
const saveFile: SaveFile = (name, content) => api().invoke('files:save', name, content)
const coworkActions: OutputsActions = {
  open: (undoId, path) => api().invoke('cowork:open', undoId, path),
  show: (undoId, path) => void api().invoke('cowork:show', undoId, path),
  undo: (undoId) => api().invoke('cowork:undo', undoId),
  undoFile: (undoId, path) => api().invoke('cowork:undo-file', undoId, path)
}

/** Below this, a report and the chat list don't both leave room for the conversation. */
const ROOM_FOR_ALL = 1180
/** Below this, what a chat made covers it (`PANE` in chatLook.ts), so a saved chat opens without it. */
const ROOM_BESIDE = 832
/** Narrower than this, the chat list starts folded, so the conversation keeps the room. */
const ROOM_FOR_LIST = 820
/** There's more room here than beside a page, so a report starts out wider. */
const REPORT_START_WIDTH = 640

/** A whole page for longer conversations and reports. */
/** Where an unsent message is kept for the tab's session: by chat, or as the new chat's. */
const draftKey = (chatId: string | null) => `scb-draft:${chatId ?? 'new'}`

export function AssistantPage() {
  const [status, setStatus] = useState<AiStatus | null>(null)
  // `send` is made once, so it reads the model chosen now from here.
  const statusRef = useRef(status)
  statusRef.current = status
  /** After the model is changed from the box. */
  const refreshStatus = useCallback(() => void api().invoke('ai:status').then(setStatus), [])
  // AI is set up, and its model changed, in a tab of its own: this one says so on coming back.
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && refreshStatus()
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [refreshStatus])
  const [turns, setTurnsState] = useState<Turn[]>([])
  // Events arrive faster than renders, so the conversation is kept here and the state follows it.
  const turnsRef = useRef<Turn[]>([])
  const setTurns = useCallback((next: Turn[]) => {
    turnsRef.current = next
    setTurnsState(next)
  }, [])
  // What's typed and not sent is kept per chat for this tab's session, so going to another chat and back finds it.
  const [draft, setDraft] = useState(() => {
    const params = new URLSearchParams(location.search)
    return params.get('temporary') === '1' && !params.get('chat') ? '' : (sessionStorage.getItem(draftKey(params.get('chat'))) ?? '')
  })
  const [streamId, setStreamIdState] = useState<string | null>(null)
  // Events for any other reply, such as one left running when a project chat started, are ignored.
  const streamRef = useRef<string | null>(null)
  const setStreamId = useCallback((next: string | null) => {
    streamRef.current = next
    setStreamIdState(next)
  }, [])
  /** A tool the reply wants to use, waiting for the person's yes. */
  const [approval, setApproval] = useState<{ id: string; text: string; reason: string; always?: string } | null>(null)
  const answerApproval = (allow: boolean, always = false) => {
    if (!approval) return
    void api().invoke('ai:agent-answer', approval.id, allow, always)
    setApproval(null)
  }
  const [chats, setChats] = useState<ChatSummary[]>([])
  /** A temporary chat keeps nothing: it isn't saved, and memory is off for it. Only a new chat can be one. */
  const [temporary, setTemporaryState] = useState(() => {
    const params = new URLSearchParams(location.search)
    return !params.get('chat') && params.get('temporary') === '1'
  })
  const temporaryRef = useRef(temporary)
  const setTemporary = (on: boolean) => {
    temporaryRef.current = on
    setTemporaryState(on)
  }
  /** The chat as last saved or read here. */
  const known = useRef<KnownChat | null>(null)
  /** Keeps the chat as it is now, unless it's temporary. */
  const saveChat = useCallback((saved: SavedTurn[]) => {
    const id = chatId.current
    if (temporaryRef.current || !id) return
    void api()
      .invoke('chats:save', id, saved)
      .then(() => (known.current = knownChat(id, saved)))
      .then(() => void api().invoke('chats:list').then(setChats))
      // Said, so a chat that stopped saving doesn't go unnoticed until it's looked for.
      .catch(() => setNotice(CHAT_NOT_SAVED))
  }, [])
  const [report, setReport] = useState<Report | null>(null)
  // A report being written shows beside the conversation as it arrives, unless it's been closed.
  const [draftHidden, setDraftHidden] = useState(false)
  const [file, setFile] = useState<FileVersion | null>(null)
  const [preset, setPreset] = useState<ReportPreset | null>(() => presetById(new URLSearchParams(location.search).get('preset') ?? '') ?? null)
  const [gallery, setGallery] = useState(false)
  const [listOpen, setListOpen] = useState(() => innerWidth >= ROOM_FOR_LIST)
  /** Every Terra Code session as a board, over the workspace. */
  const [board, setBoard] = useState(false)
  /** Projects or Artifacts, shown in place of the conversation, from the sidebar or the address (?view=projects). */
  const [section, setSectionState] = useState<AssistantSection | null>(() => {
    const params = new URLSearchParams(location.search)
    const wanted = params.get('view')
    return wanted === 'projects' || wanted === 'artifacts' ? wanted : params.get('project') ? 'projects' : null
  })
  const [openProject, setOpenProjectState] = useState<string | null>(() => new URLSearchParams(location.search).get('project'))
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const refreshProjects = useCallback(() => void api().invoke('projects:list').then(setProjects), [])
  useEffect(refreshProjects, [refreshProjects])
  /** The project this conversation is in: its instructions and files go with each message. */
  const projectRef = useRef<string | null>(null)
  const [chatProject, setChatProject] = useState<string | null>(null)
  /** The project this chat is in, and what answers here: its own model, or the usual one. */
  const inProject = projects.find((project) => project.id === chatProject)
  const own = inProject?.model && inProject.model.model !== status?.model ? inProject.model : null
  const model = own?.model ?? status?.model
  const vision = own ? visionGuess(own.model) : status?.vision
  const showSection = useCallback((next: AssistantSection | null, project: string | null = null) => {
    setSectionState(next)
    setOpenProjectState(project)
    const url = new URL(location.href)
    url.searchParams.delete('view')
    url.searchParams.delete('project')
    if (next === 'artifacts') url.searchParams.set('view', 'artifacts')
    if (next === 'projects') url.searchParams.set(project ? 'project' : 'view', project ?? 'projects')
    history.replaceState(null, '', url)
    document.title = next === 'projects' ? 'Projects' : next === 'artifacts' ? 'Artifacts' : 'Assistant'
  }, [])
  // Made narrow later, the list folds too; opened again by hand, it's left open.
  useEffect(() => {
    let wide = innerWidth >= ROOM_FOR_LIST
    const onResize = () => {
      const now = innerWidth >= ROOM_FOR_LIST
      if (wide && !now) setListOpen(false)
      wide = now
    }
    addEventListener('resize', onResize)
    return () => removeEventListener('resize', onResize)
  }, [])
  const [reportWidth, setReportWidth] = useState(REPORT_START_WIDTH)
  const [designs, setDesigns] = useState<Record<string, ReportThemeId>>({})
  const [customPresets, setCustomPresets] = useState<ReportPreset[]>([])
  useEffect(() => {
    void api()
      .invoke('presets:list')
      .then((list) => {
        setCustomPresets(list)
        // A saved template can be asked for in the address too.
        const wanted = new URLSearchParams(location.search).get('preset')
        const found = list.find((preset) => preset.id === wanted)
        if (found) setPreset(found)
      })
  }, [])
  useEffect(() => {
    void api().invoke('settings:get').then((settings) => setReportWidth(Math.max(REPORT_START_WIDTH, settings.reportWidth)))
  }, [])
  const opened = new URLSearchParams(location.search).get('chat')
  const openedCode = opened !== null && isCodeChat(opened) ? opened : null
  const chatId = useRef<string | null>(openedCode ? null : opened)
  const [codeChat] = useState(openedCode)
  const draftKeyRef = useRef<string | null>(null)
  useEffect(() => {
    // A temporary chat keeps nothing, its draft included.
    if (temporaryRef.current) {
      if (draftKeyRef.current) sessionStorage.removeItem(draftKeyRef.current)
      draftKeyRef.current = null
      return
    }
    const key = draftKey(chatId.current)
    // A new chat's draft moves with it once it's sent and has a name of its own.
    if (draftKeyRef.current !== null && draftKeyRef.current !== key) sessionStorage.removeItem(draftKeyRef.current)
    draftKeyRef.current = key
    if (draft.trim()) sessionStorage.setItem(key, draft)
    else sessionStorage.removeItem(key)
  }, [draft])
  const [codeId, setCodeId] = useState(openedCode)
  const codeIdRef = useRef(openedCode)
  const [view, setViewState] = useState<View>(openedCode || new URLSearchParams(location.search).get('mode') === 'code' ? 'code' : 'chat')
  // Esc anywhere on the page stops the reply, not only in the box. In Terra Code it's that session's.
  useEscapeStops(!!streamId && view === 'chat', () => {
    if (streamRef.current) void api().invoke('ai:cancel', streamRef.current)
  })
  // Only made once it's first shown, then kept, so going to Chat and back doesn't lose a run in progress.
  const [codeOpened, setCodeOpened] = useState(view === 'code')
  const [codeTask, setCodeTask] = useState<string | null>(null)
  // A chat handed over waits in Terra Code's box, to check the folder before it starts; /code starts at once.
  const [codeSeedOnly, setCodeSeedOnly] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const takeCodeTask = useCallback(() => setCodeTask(null), [])
  const setView = useCallback((next: View) => {
    setViewState(next)
    if (next === 'code') setCodeOpened(true)
    const url = new URL(location.href)
    if (next === 'code') url.searchParams.set('mode', 'code')
    else url.searchParams.delete('mode')
    const shown = next === 'code' ? codeIdRef.current : chatId.current
    if (shown) url.searchParams.set('chat', shown)
    else url.searchParams.delete('chat')
    history.replaceState(null, '', url)
    document.title = next === 'code' ? 'Terra Code' : 'Assistant'
  }, [])
  // Tabs picked for research stay picked for follow-up questions, until they're taken off.
  // The tab menu's "Make a report from these tabs" opens this page with them already picked.
  const [research, setResearch] = useState<number[]>(() =>
    (new URLSearchParams(location.search).get('tabs') ?? '').split(',').map(Number).filter((id) => Number.isInteger(id) && id > 0).slice(0, MAX_MENTIONED_TABS)
  )
  const [researchTabs, setResearchTabs] = useState<PickableTab[]>([])
  const [picking, setPicking] = useState(false)
  const researchRef = useRef<number[]>([])
  // What the assistant may do in the browser without asking: kept between chats, as Claude keeps its mode.
  const [permission, setPermissionState] = useState<ChatPermission>('ask')
  const permissionRef = useRef<ChatPermission>('ask')
  const setPermission = (next: ChatPermission) => {
    permissionRef.current = next
    setPermissionState(next)
    void api().invoke('settings:set', { assistantPermission: next })
  }
  /** How hard the model thinks, kept on this device like the permission. */
  const [effort, setEffortState] = useState<CoderEffort | null>(null)
  const effortRef = useRef<CoderEffort | null>(null)
  const setEffort = (next: CoderEffort | null) => {
    effortRef.current = next
    setEffortState(next)
    void api().invoke('settings:set', { assistantEffort: next })
  }
  useEffect(() => {
    void api().invoke('settings:get').then((settings) => {
      permissionRef.current = settings.assistantPermission
      setPermissionState(settings.assistantPermission)
      effortRef.current = settings.assistantEffort
      setEffortState(settings.assistantEffort)
    })
  }, [])
  /** Photos waiting to go with the next message. */
  const [photos, setPhotosState] = useState<string[]>([])
  const photosRef = useRef<string[]>([])
  const setPhotos = useCallback((next: string[]) => {
    photosRef.current = next
    setPhotosState(next)
  }, [])
  const photoInput = useRef<HTMLInputElement>(null)
  /** Documents waiting to go with the next message, as text read by the main process. */
  const [documents, setDocumentsState] = useState<AttachedDocument[]>([])
  const documentsRef = useRef<AttachedDocument[]>([])
  const setDocuments = useCallback((next: AttachedDocument[]) => {
    documentsRef.current = next
    setDocumentsState(next)
  }, [])
  const documentInput = useRef<HTMLInputElement>(null)
  /** The folder handed to this chat (Cowork): its files can be read and, as the mode says, changed. */
  const [folder, setFolderState] = useState<CoworkFolder | null>(null)
  const folderRef = useRef<CoworkFolder | null>(null)
  const setFolder = useCallback((next: CoworkFolder | null) => {
    folderRef.current = next
    setFolderState(next)
    if (chatId.current && !temporaryRef.current) void api().invoke('cowork:remember', chatId.current, next?.id ?? null)
  }, [])
  const [recentFolders, setRecentFolders] = useState<{ name: string; path: string }[]>([])
  /** Takes what picking a folder gave: the folder, or why it can't be used. True once one is set. */
  const tookFolder = (picked: CoworkPick) => {
    if (!picked) return false
    if ('error' in picked) {
      setNotice(picked.error)
      return false
    }
    setNotice(null)
    setFolder(picked.folder)
    focusBox()
    return true
  }
  const pickFolder = () => api().invoke('cowork:pick').then(tookFolder)
  useEffect(() => void api().invoke('cowork:recent').then(setRecentFolders, () => undefined), [folder])
  const [webSearch, setWebSearchState] = useState(false)
  const webSearchRef = useRef(false)
  const setWebSearch = (on: boolean) => {
    webSearchRef.current = on
    setWebSearchState(on)
  }
  useEffect(() => {
    researchRef.current = research
    void loadTabs().then((open) => {
      setResearchTabs(research.flatMap((id) => open.filter((tab) => tab.id === id)))
      // A tab closed since it was picked can't be read any more.
      if (open.filter((tab) => research.includes(tab.id)).length !== research.length) setResearch(research.filter((id) => open.some((tab) => tab.id === id)))
    })
  }, [research])
  const logRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  /** After a starter or a tab is picked, the box is where the typing goes next, with the caret at the end. */
  const focusBox = () =>
    requestAnimationFrame(() => {
      const box = boxRef.current
      if (!box) return
      box.focus()
      box.setSelectionRange(box.value.length, box.value.length)
    })

  /** Older messages /compact summed up: the summary goes in their place. Forgotten with the chat. */
  const summary = useRef<{ text: string; upTo: number } | null>(null)
  const [remembered, setRemembered] = useState<Record<number, 'kept' | 'dismissed' | 'full'>>({})

  /** The newest message replaces one that was answered (Retry, or edited): what's saved stays until the new reply is in. */
  const replacing = useRef(false)
  /** `images` are the photos for this message; any waiting in the box go with it otherwise. Documents go only when the box sends them. */
  const send = useCallback((text: string, images: string[] = photosRef.current, attached: AttachedDocument[] = [], model?: ModelRef) => {
    const asked = text.trim() || (attached.length ? (attached.length > 1 ? DOCUMENTS_QUESTION : DOCUMENT_QUESTION) : images.length ? PHOTO_QUESTION : '')
    if (!asked) return
    const question = attached.length ? withDocuments(asked, attached) : asked
    if (attached.length) setDocuments([])
    const id = crypto.randomUUID()
    if (!chatId.current) {
      chatId.current = crypto.randomUUID()
      // A new chat keeps the folder it started with, for when it's opened again.
      if (folderRef.current && !temporaryRef.current) void api().invoke('cowork:remember', chatId.current, folderRef.current.id)
    }
    setStreamId(id)
    setDraftHidden(false)
    setPhotos([])
    const asking = { role: 'user' as const, content: question, ...(images.length ? { images } : {}) }
    // A failed reply that changed files stays in view with its Undo; the model is sent only what was said.
    const history: Turn[] = [...turnsRef.current.filter((t) => t.content && !t.error), asking]
    // The reply keeps the model it came from, shown faintly under it and in the export.
    // Retry with another model names its own for this one reply (1.1.7).
    const replyModel = model?.model ?? statusRef.current?.model
    setTurns([...turnsRef.current.filter(isKept), asking, { role: 'assistant', content: '', ...(replyModel ? { model: replyModel } : {}), ...(model ? { via: model } : {}) }])
    // Kept from the start, so a page closed or reloaded halfway through the reply doesn't take the question with it.
    if (!replacing.current) saveChat(toSave(turnsRef.current))
    void api().invoke('ai:send', id, {
      // Photos stay with the chat so a follow-up can still see them, the newest few that fit.
      messages: withSummary(newestPictures(history.map(({ role, content, images: sent }) => ({ role, content, ...(sent?.length ? { images: sent } : {}) }))), summary.current),
      tabId: null,
      includePage: false,
      extraTabIds: researchRef.current,
      selection: null,
      webSearch: webSearchRef.current,
      permission: permissionRef.current,
      notices: true,
      ...(folderRef.current ? { folderId: folderRef.current.id } : {}),
      ...(temporaryRef.current ? { temporary: true } : {}),
      ...(effortRef.current ? { effort: effortRef.current } : {}),
      ...(projectRef.current ? { projectId: projectRef.current } : {}),
      ...(model ? { model } : {})
    }).catch(() => {
      // Turned down before any reply started: no event will come, so the chat stops waiting here (1.1.8).
      if (streamRef.current !== id) return
      const last = turnsRef.current.at(-1)
      if (last?.role === 'assistant') setTurns([...turnsRef.current.slice(0, -1), { ...last, error: SEND_FAILED }])
      setStreamId(null)
      setApproval(null)
    })
  }, [setTurns, setStreamId, setPhotos, setDocuments, saveChat])

  /** Reads photos picked, pasted or dropped, up to the number a message takes. */
  const addPhotos = async (files: File[]) => {
    const pictures = files.filter((file) => file.type.startsWith('image/'))
    if (pictures.length === 0) return
    if (vision === false) return setNotice(`${model ?? 'This model'} doesn’t take photos. Pick a model that does, under the box.`)
    const room = MAX_CHAT_IMAGES - photosRef.current.length
    const read = (await Promise.all(pictures.slice(0, Math.max(0, room)).map(readPhoto))).filter((url): url is string => !!url)
    if (pictures.length > room) setNotice(`Up to ${MAX_CHAT_IMAGES} photos go with a message.`)
    else if (read.length < pictures.length) setNotice('A photo couldn’t be read. PNG, JPEG, WebP, GIF and most other pictures work.')
    else setNotice(null)
    if (read.length) setPhotos([...photosRef.current, ...read].slice(0, MAX_CHAT_IMAGES))
    focusBox()
  }

  /** Reads documents picked, pasted or dropped, up to the number a message takes. */
  const addDocuments = async (files: File[]) => {
    const picked = files.filter((file) => isDocumentName(file.name))
    if (picked.length === 0) return setNotice('Those can’t be read here. PDF, Word, Excel, PowerPoint and text files can.')
    const room = MAX_ATTACHED_DOCUMENTS - documentsRef.current.length
    const read = await Promise.all(
      picked.slice(0, Math.max(0, room)).map(async (file) => {
        const result = await api().invoke('files:read-document', file.name, new Uint8Array(await file.arrayBuffer())).catch(() => ({ error: `${file.name} couldn’t be read.` }))
        return 'text' in result ? { name: file.name, text: result.text } : result.error
      })
    )
    const problems = read.filter((one): one is string => typeof one === 'string')
    const added = read.filter((one): one is AttachedDocument => typeof one !== 'string')
    if (picked.length > room) setNotice(`Up to ${MAX_ATTACHED_DOCUMENTS} documents go with a message.`)
    else setNotice(problems[0] ?? null)
    if (added.length) setDocuments([...documentsRef.current, ...added].slice(0, MAX_ATTACHED_DOCUMENTS))
    focusBox()
  }

  const showReport = useCallback((next: Report | null) => {
    setReport(next)
    if (next) setFile(null)
    if (next && innerWidth < ROOM_FOR_ALL) setListOpen(false)
  }, [])
  const showFile = useCallback((next: FileVersion | null) => {
    setFile(next)
    if (next) setReport(null)
    if (next && innerWidth < ROOM_FOR_ALL) setListOpen(false)
  }, [])
  // While a cut-off reply is being continued, the two halves already read as one.
  const thread = useMemo(() => {
    const [earlier, asked, last] = turns.slice(-3)
    if (!streamId || !earlier || !last || earlier.role !== 'assistant' || asked?.content !== CONTINUE_PROMPT) return turns
    return [...turns.slice(0, -3), { ...earlier, note: undefined, content: stitchReply(earlier.content, last.content) }]
  }, [turns, streamId])
  /** Puts a sent message back in the box and the conversation back to before it, to change and send again. */
  const editFrom = (index: number) => {
    const turn = turnsRef.current[index]
    if (!turn || turn.role !== 'user' || streamId || keepsChanges(index)) return
    setDraft(shownMessage(turn.content))
    setPhotos(turn.images ?? [])
    setDocuments(documentsOf(turn.content))
    const kept = turnsRef.current.slice(0, index)
    summary.current = keptSummary(kept, summary.current)
    // A new reply in the same place gets its own "Remember this?" offer.
    setRemembered((current) => Object.fromEntries(Object.entries(current).filter(([key]) => Number(key) < index)))
    replacing.current = true
    setTurns(kept)
    setApproval(null)
  }
  const reportDraft = useMemo(() => (streamId && thread.at(-1)?.role === 'assistant' ? (splitReply(thread.at(-1)!.content, false).draft ?? null) : null), [thread, streamId])
  const drafting = reportDraft !== null && !draftHidden
  useEffect(() => {
    if (drafting && innerWidth < ROOM_FOR_ALL) setListOpen(false)
  }, [drafting])
  // Files only count once their reply has finished.
  const { files, changes } = useMemo(() => conversationFiles(streamId ? thread.slice(0, -1) : thread), [thread, streamId])

  const refreshChats = useCallback(() => void api().invoke('chats:list').then(setChats), [])
  useEffect(refreshChats, [refreshChats])
  // An opened chat that's in a project carries on in it.
  useEffect(() => {
    const mine = chats.find((chat) => chat.id === chatId.current)
    if (mine?.project && projectRef.current === null) {
      projectRef.current = mine.project
      setChatProject(mine.project)
    }
  }, [chats])

  // The chat Terra Code is showing, kept in the address so a reload comes back to it.
  const onCodeChat = useCallback((id: string | null) => {
    codeIdRef.current = id
    setCodeId(id)
    if (new URLSearchParams(location.search).get('mode') === 'code' || id === null) {
      const url = new URL(location.href)
      if (id) url.searchParams.set('chat', id)
      else url.searchParams.delete('chat')
      history.replaceState(null, '', url)
    }
    if (id) refreshChats()
  }, [refreshChats])

  const deleteChat = (id: string) => {
    if (isCodeChat(id)) void api().invoke('coder:reset', id)
    void api().invoke('chats:delete', id).then(refreshChats)
    if (id === chatId.current) location.href = 'sc://assistant/'
    if (id === codeIdRef.current) location.href = 'sc://assistant/?mode=code'
  }

  useEffect(() => {
    const onEvent = (event: AssistantEvent) => {
      if (event.streamId !== streamRef.current) return
      const update = (patch: (last: Turn) => Turn) => {
        const last = turnsRef.current.at(-1)
        // Anything after it was asked again means it got through, or gave up.
        if (last) setTurns([...turnsRef.current.slice(0, -1), patch({ ...last, retrying: undefined })])
      }
      if (event.type === 'retrying') update((last) => ({ ...last, retrying: { why: event.why, seconds: event.seconds } }))
      if (event.type === 'restart') update((last) => ({ ...last, content: takeBack(last.content, event.dropText), thinking: takeBack(last.thinking ?? '', event.dropReasoning) }))
      if (event.type === 'text') update((last) => ({ ...last, content: last.content + event.text }))
      if (event.type === 'step') update((last) => ({ ...last, steps: [...(last.steps ?? []), event.text] }))
      if (event.type === 'plan') update((last) => ({ ...last, plan: event.steps }))
      if (event.type === 'outputs') {
        update((last) => ({ ...last, outputs: event.outputs }))
        // Saved as they change: whatever becomes of the reply, their Undo is still under it when the chat is opened again.
        saveChat(toSave(turnsRef.current))
      }
      if (event.type === 'notice') update((last) => ({ ...last, notice: event.notice }))
      if (event.type === 'reasoning') update((last) => ({ ...last, thinking: (last.thinking ?? '') + event.text }))
      if (event.type === 'usage') update((last) => ({ ...last, tokens: (last.tokens ?? 0) + event.inputTokens + event.outputTokens }))
      if (event.type === 'approval') setApproval({ id: event.approvalId, text: event.text, reason: event.reason, always: event.always })
      if (event.type === 'context') update((last) => ({ ...last, pageTitle: event.title, truncated: event.truncated, source: event.source, ...(event.sources ? { sources: event.sources } : {}) }))
      if (event.type === 'error') {
        update((last) => ({ ...last, error: event.message, network: !!event.network }))
        setStreamId(null)
        setApproval(null)
      }
      if (event.type === 'done') {
        setStreamId(null)
        setApproval(null)
        // A continued reply joins the one it carried on, and a report asked for again replaces the unreadable one.
        const settled = settleReply(turnsRef.current)
        const note = event.stopReason ? STOP_NOTES[event.stopReason] : undefined
        setTurns(settled.turns.map((turn, index) => (index === settled.turns.length - 1 ? { ...turn, note } : turn)))
        const current = turnsRef.current
        // One more try, by itself, for a report that came back unreadable.
        if (settled.repair && !note) {
          send(REPAIR_PROMPT, [], [], current.findLast((turn) => turn.role === 'assistant')?.via)
          return
        }
        const last = current.at(-1)
        // Stopped before a word of it came: the reply it would have replaced stays saved.
        if (replacing.current && last && !isKept(last)) return
        replacing.current = false
        const saved = toSave(current)
        if (saved.length > 0) saveChat(saved)
        const written = latestReport(current.slice(-1))
        const made = newestFile(current)
        if (made.file) showFile(made.file)
        else if (written) showReport(written)
      }
    }
    return api().onAssistantEvent(onEvent)
  }, [refreshChats, showReport, showFile, setTurns, setStreamId, send, saveChat])

  // Loads what this page was opened for, once the status says whether AI is ready.
  useEffect(() => {
    let cancelled = false
    void api()
      .invoke('ai:status')
      .then(async (next) => {
        if (cancelled) return
        setStatus(next)
        if (chatId.current) {
          const chat = await api().invoke('chats:get', chatId.current)
          void api().invoke('chats:designs', chatId.current).then((saved) => !cancelled && setDesigns(saved))
          if (chat && !cancelled) {
            known.current = knownChat(chat.id, chat.turns)
            setTurns(chat.turns)
            // It carries on in the folder it worked in, if that's still there.
            void api().invoke('cowork:for-chat', chatId.current).then((found) => {
              if (found && !cancelled) {
                folderRef.current = found
                setFolderState(found)
              }
            })
            const newest = conversationFiles(chat.turns).files
            // From Artifacts: the report or file asked for, rather than the newest.
            const params = new URLSearchParams(location.search)
            // From Search chats: the message that matched, once it's drawn and the log has settled at the end.
            const find = params.get('find')
            if (find) {
              setTimeout(() => {
                if (logRef.current) markFound(logRef.current.querySelectorAll('[data-turn]'), find.split(/\s+/))
                const url = new URL(location.href)
                url.searchParams.delete('find')
                history.replaceState(null, '', url)
              }, 200)
            }
            const wanted = params.get('open')
            if (wanted && params.get('kind') === 'file' && newest.get(wanted)) return showFile(newest.get(wanted)!.at(-1)!)
            const named = wanted && params.get('kind') === 'report' ? chat.turns.flatMap((turn) => (turn.role === 'assistant' ? repliesReports(turn.content) : [])).filter((found) => found.title === wanted).at(-1) : undefined
            if (named) return showReport(named)
            if (innerWidth < ROOM_BESIDE) return
            const lastFile = [...newest.values()].map((versions) => versions.at(-1)!).sort((a, b) => a.turn - b.turn).at(-1)
            const lastReport = latestReport(chat.turns)
            if (lastFile && !lastReport) showFile(lastFile)
            else showReport(lastReport)
          }
          return
        }
        const prompt = await api().invoke('ai:take-prompt')
        if (prompt && next.ready && !cancelled) send(prompt)
      })
    return () => {
      cancelled = true
    }
  }, [send, showReport, showFile, setTurns])

  // Back from the side panel or another tab, where the same chat may have gone on: the next save from here would drop that.
  useEffect(() => {
    const idle = () => !streamRef.current && !replacing.current && known.current !== null && known.current.id === chatId.current
    const back = async () => {
      if (document.visibilityState !== 'visible' || !idle()) return
      const chat = await api().invoke('chats:get', known.current!.id)
      if (!chat || !idle() || chat.id !== known.current!.id) return
      const saved = knownChat(chat.id, chat.turns)
      if (saved.turns === known.current!.turns) return
      known.current = saved
      summary.current = null
      setTurns(caughtUp(turnsRef.current, chat.turns))
    }
    const onBack = () => void back()
    addEventListener('focus', onBack)
    document.addEventListener('visibilitychange', onBack)
    return () => {
      removeEventListener('focus', onBack)
      document.removeEventListener('visibilitychange', onBack)
    }
  }, [setTurns])

  /** The conversation as last drawn: opening a saved chat, or coming back from Code or Projects, draws it anew. */
  const drawnLog = useRef<DrawnLog | null>(null)
  useLayoutEffect(() => {
    drawnLog.current = logRef.current && followEnd(logRef.current, saidIn(turns), drawnLog.current)
  }, [turns, approval, view, section])

  // The reply that wrote the open report: its sources are the report's, and edits are made in it.
  const reportTurn = report ? thread.findIndex((turn) => turn.role === 'assistant' && repliesReports(turn.content).some((found) => JSON.stringify(found) === JSON.stringify(report))) : -1
  const editReport = (edited: Report) => {
    const next = asWritten(edited)
    if (!report || !next || reportTurn === -1 || streamId) return
    const content = replaceReport(turns[reportTurn]!.content, report, next)
    if (content === null) return
    const updated = turns.map((turn, index) => (index === reportTurn ? { ...turn, content } : turn))
    setTurns(updated)
    setReport(next)
    if (next.title !== report.title && designs[report.title]) setDesigns({ ...designs, [next.title]: designs[report.title]! })
    saveChat(toSave(updated))
  }
  const pickDesign = (theme: ReportThemeId) => {
    if (!report) return
    setDesigns({ ...designs, [report.title]: theme })
    chatId.current ??= crypto.randomUUID()
    if (!temporaryRef.current) void api().invoke('chats:set-design', chatId.current, report.title, theme)
  }

  /** Copies the conversation up to this reply into a new chat, in the same project and folder, and opens it. */
  const branchFrom = async (index: number) => {
    const kept = toSave(turnsRef.current.slice(0, index + 1))
    if (kept.length === 0) return
    const id = crypto.randomUUID()
    await api().invoke('chats:save', id, kept)
    // With Keep chats off nothing is saved, so there'd be nothing to open.
    if (!(await api().invoke('chats:get', id))) return setNotice('Chats aren’t kept, so there’s nowhere to branch to. Turn on Keep chats in AI setup.')
    const title = chats.find((chat) => chat.id === chatId.current)?.name || chatTitle(kept)
    await api().invoke('chats:flag', id, { name: `${title} · branch`, ...(projectRef.current ? { project: projectRef.current } : {}) })
    if (folderRef.current) await api().invoke('cowork:remember', id, folderRef.current.id)
    location.href = `sc://assistant/?chat=${encodeURIComponent(id)}`
  }

  /** Replies after this point that changed files and weren't undone: replacing them would lose their Undo. */
  const changedFilesAfter = (index: number) => turnsRef.current.slice(index).find((turn) => turn.outputs && !turn.outputs.undone)?.outputs ?? null
  const keepsChanges = (index: number) => {
    const changed = changedFilesAfter(index)
    if (changed) setNotice(`A reply after this changed files in ${changed.folder.name}. Undo them under it first, or ask in a new message.`)
    return !!changed
  }

  const retry = () => retryWith()
  /** The newest question asked again, on the chat's model or, for this reply only, another (1.1.7). */
  const retryWith = (model?: ModelRef) => {
    if (streamId) return
    const lastUser = turns.findLastIndex((turn) => turn.role === 'user')
    if (lastUser === -1 || keepsChanges(lastUser)) return
    const { content: text, images, pictures } = turns[lastUser]!
    // A reopened chat has only the count of its photos: asked again without them, the model couldn't see what was asked about.
    if (!images?.length && pictures) return setNotice('The photos in this message weren’t kept with the chat. Attach them again to ask about them.')
    setRemembered((current) => Object.fromEntries(Object.entries(current).filter(([key]) => Number(key) < lastUser)))
    replacing.current = true
    setTurns(turns.slice(0, lastUser))
    send(text, images ?? [], [], model)
  }

  /** /compact: older messages summed up by the model, so a long chat can keep going. */
  const compact = () => {
    const kept = turnsRef.current.filter((turn) => turn.content && !turn.error)
    const upTo = kept.length - 2
    if (upTo < 2) return setNotice('There’s too little in this chat to sum up yet.')
    setTurns(turnsRef.current.filter(isKept))
    setNotice('Summing up the chat so far…')
    const summed = chatId.current
    void api()
      .invoke('ai:compact', kept.slice(0, upTo).map(({ role, content }) => ({ role, content })))
      .then(
        (text) => {
          // One that comes back after another chat was started, or this one was cut short, belongs to nothing.
          const still = chatId.current === summed ? keptSummary(turnsRef.current, { text, upTo }) : null
          if (!still) return setNotice(null)
          summary.current = still
          setNotice(`Summed up the first ${upTo} messages to make room. The model now reads the summary in their place.`)
        },
        (error: Error) => setNotice(`Couldn’t sum up the chat: ${error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
      )
  }

  const submit = () => {
    if (streamId || (!draft.trim() && photos.length === 0 && documents.length === 0)) return
    setNotice(null)
    if (isCompactCommand(draft)) {
      setDraft('')
      return compact()
    }
    const note = rememberCommand(draft)
    if (note !== null) {
      setDraft('')
      void api().invoke('memory:add', note).then((saved) => setNotice(saved ? 'Remembered. You can see and edit notes in AI setup.' : MEMORY_FULL))
      return
    }
    const task = codeCommand(draft)
    if (task !== null) {
      setDraft('')
      setCodeSeedOnly(false)
      setCodeTask(task || null)
      setView('code')
      return
    }
    send(preset ? presetPrompt(preset, draft, false) : draft, photosRef.current, documentsRef.current)
    setPreset(null)
    setDraft('')
  }

  /** A new chat in a project, started from its page: the project's words go with every message. */
  const startInProject = (project: string, text: string) => {
    // The chat it replaces may still be replying, and its summary and open report aren't this one's.
    if (streamRef.current) void api().invoke('ai:cancel', streamRef.current)
    summary.current = null
    setRemembered({})
    setApproval(null)
    setReport(null)
    setFile(null)
    setDesigns({})
    // Nor are its folder, the tabs picked for it, what was waiting in its box, or its being temporary.
    folderRef.current = null
    setFolderState(null)
    researchRef.current = []
    setResearch([])
    setPhotos([])
    setDocuments([])
    setTemporary(false)
    projectRef.current = project
    setChatProject(project)
    chatId.current = crypto.randomUUID()
    replacing.current = false
    void api().invoke('chats:flag', chatId.current, { project })
    showSection(null)
    setTurns([])
    send(text)
  }
  const projectName = inProject?.name
  const sidebar = (
    <ChatSidebar
      chats={chats}
      current={section ? null : chatId.current}
      projects={projects}
      section={section}
      onSection={(next) => showSection(section === next && !openProject ? null : next)}
      onDelete={deleteChat}
      onChanged={() => {
        refreshChats()
        refreshProjects()
      }}
      head={<SidebarHead view={view} onView={setView} onHide={() => setListOpen(false)} />}
    />
  )
  /** With the sidebar folded away, its button and the mode switch sit at the top of the page instead. */
  const unfold = !listOpen && (
    <>
      <IconButton label={view === 'code' ? 'Show sessions' : 'Show chats'} side="right" onClick={() => setListOpen(true)}>
        <PanelLeft size={18} />
      </IconButton>
      <ViewSwitch view={view} onChange={setView} />
    </>
  )
  const openChat = chats.find((chat) => chat.id === chatId.current) ?? null
  const savedTurns = () => turns.filter((turn) => turn.content && !turn.error).map(({ role, content, pageTitle, outputs, model }) => ({ role, content, ...(pageTitle ? { pageTitle } : {}), ...(outputs ? { outputs } : {}), ...(model ? { model } : {}) }))
  const exportChat = () => void api().invoke('chats:export', savedTurns())
  /** The same words as the Markdown export, laid out as a PDF (1.1.7). */
  const exportChatPdf = () => {
    const kept = savedTurns()
    if (!kept.length) return
    void api()
      .invoke('export:pdf', markdownBody(chatMarkdown(kept, new Date())), openChat?.title ?? chatFileName(kept).replace(/\.md$/, ''))
      .catch((error: Error) => setNotice(`Couldn’t save the PDF: ${error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`))
  }
  const empty = turns.length === 0
  // Saved chats can still be read with no AI set up.
  if (view === 'chat' && !codeOpened && !section && status && !status.ready && turns.length === 0) {
    return (
      <div className="flex h-full">
        {listOpen && sidebar}
        <div className="grid min-w-0 flex-1 place-items-center px-8 pb-[16vh]">
          <div className="flex w-full max-w-130 flex-col items-start gap-4">
            <h1>Set up AI to start chatting</h1>
            <p className="pb-2">Use your own key, a model running on this computer, or scTerra AI where it’s offered.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => void api().invoke('browser:open', 'sc://ai/')}>
                Set up AI
              </Button>
              {/* Folded away in a narrow window, saved chats are still a press away. */}
              {!listOpen && chats.length > 0 && <Button onClick={() => setListOpen(true)}>Saved chats</Button>}
            </div>
          </div>
        </div>
      </div>
    )
  }

  // How big the message is before it goes, once it's big, so one too big for the model is caught here (1.1.6).
  const outgoing = estimateTokens(draft.length + documents.reduce((sum, document) => sum + Math.min(document.text.length, MAX_DOCUMENT_CHARS), 0))
  const room = model ? contextWindowFor(model) : null
  const messageSize =
    outgoing >= BIG_MESSAGE_TOKENS ? (
      <p role="status" className={cx('px-1 text-xs tabular-nums', room && outgoing > room * 0.8 ? 'text-danger' : 'text-ink-2')}>
        About {shortCount(outgoing)} tokens
        {room && outgoing > room * 0.8 ? `: more than ${model ?? 'this model'} can comfortably take (about ${shortCount(room)}). Take some out, or pick a model with more room.` : ''}
      </p>
    ) : null
  const composer = (
    <div className="relative mx-auto flex w-full max-w-196 shrink-0 flex-col gap-2 px-8 pb-5 @max-[30rem]/chat:px-4" hidden={!status?.ready}>
      {gallery && (
        // Over the conversation rather than taking its room, once there is one.
        <div className={empty ? '' : 'absolute inset-x-8 bottom-full z-20 pb-2 @max-[30rem]/chat:inset-x-4'}>
        <PresetGallery
          wide
          custom={customPresets}
          onDelete={(id) => void api().invoke('presets:delete', id).then(setCustomPresets)}
          onClose={() => setGallery(false)}
          onPick={(picked) => {
            setPreset(picked)
            setGallery(false)
          }}
        />
        </div>
      )}
      {picking && (
        <TabPicker
          load={loadTabs}
          picked={research}
          onChange={setResearch}
          onClose={() => {
            setPicking(false)
            focusBox()
          }}
        />
      )}
      {notice && <p role="status" className="px-1 text-sm text-ink-2">{notice}</p>}
      {permission === 'full' && <FullAutoStrip onOff={() => setPermission('auto')} />}
      <div className={BOX}>
        {/* What goes with the message sits in the box, above the words. */}
        {(preset || researchTabs.length > 0 || photos.length > 0 || documents.length > 0 || folder) && (
          <div className="flex flex-col gap-1.5 px-3 pt-3">
            <PhotoStrip photos={photos} onRemove={(at) => setPhotos(photos.filter((_, index) => index !== at))} />
            <DocumentStrip
              documents={documents}
              onRemove={(at) => setDocuments(documents.filter((_, index) => index !== at))}
              onUnpaste={(at) => {
                const text = documents[at]?.text ?? ''
                setDocuments(documents.filter((_, index) => index !== at))
                setDraft((current) => (current.trim() ? `${current.trimEnd()}\n\n${text}` : text))
                focusBox()
              }}
            />
            {folder && (
              // The folder stays with the chat, for every message, until it's taken off.
              <div className={cx(ATTACHED, 'h-9 w-fit max-w-full pr-1 pl-2.5')}>
                <button
                  type="button"
                  title={`${folder.path}\nThe assistant can read the files here and, as the mode under the box says, change them. Press to open the folder.`}
                  onClick={() => void api().invoke('cowork:open-folder', folder.id)}
                  className="flex min-w-0 items-center gap-2 font-medium"
                >
                  <FolderOpen aria-hidden size={16} className="shrink-0" />
                  <span className="truncate">{folder.name}</span>
                </button>
                <IconButton size="sm" label={`Stop working in ${folder.name}`} onClick={() => setFolder(null)}>
                  <X size={14} />
                </IconButton>
              </div>
            )}
            {preset && <PresetChip preset={preset} onRemove={() => setPreset(null)} />}
            <PickedTabs tabs={researchTabs} onRemove={(id) => setResearch(research.filter((other) => other !== id))} />
          </div>
        )}
        <textarea
          ref={boxRef}
          autoFocus
          rows={2}
          value={draft}
          aria-label="Message the assistant"
          placeholder={preset ? `What should the ${preset.name.toLowerCase()} be about?` : 'Ask anything. @ adds tabs, /code works on a project folder'}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            // A copied photo goes with the message, rather than as its address in the words.
            const pictures = [...e.clipboardData.files].filter((one) => one.type.startsWith('image/'))
            const papers = [...e.clipboardData.files].filter((one) => !one.type.startsWith('image/') && isDocumentName(one.name))
            if (pictures.length || papers.length) {
              e.preventDefault()
              if (pictures.length) void addPhotos(pictures)
              if (papers.length) void addDocuments(papers)
              return
            }
            // A long paste goes as a document, as in the Claude app, so the box stays short (1.1.6).
            const pasted = e.clipboardData.getData('text/plain')
            if (pasted.length > LONG_PASTE_CHARS && documentsRef.current.length < MAX_ATTACHED_DOCUMENTS) {
              e.preventDefault()
              setDocuments([...documentsRef.current, { name: PASTED_TEXT_NAME, text: pasted }])
              return
            }
            pasteCleanly(e)
          }}
          onDragOver={(e) => {
            if ([...e.dataTransfer.items].some((item) => item.kind === 'file')) e.preventDefault()
          }}
          onDrop={(e) => {
            const pictures = [...e.dataTransfer.files].filter((one) => one.type.startsWith('image/'))
            const papers = [...e.dataTransfer.files].filter((one) => !one.type.startsWith('image/'))
            if (pictures.length === 0 && papers.length === 0) return
            e.preventDefault()
            if (pictures.length) void addPhotos(pictures)
            if (papers.length) void addDocuments(papers)
          }}
          onKeyDown={(e) => {
            // Enter that picks the words from a Japanese, Chinese or Korean input method isn't sending.
            if (isComposing(e)) return
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
            // As in Claude: Esc in the box stops the reply that's coming in.
            if (e.key === 'Escape' && streamId) {
              e.preventDefault()
              void api().invoke('ai:cancel', streamId)
            }
            // "@" starting a word picks tabs to go with the message, as @ mentions do in the side panel.
            const caret = e.currentTarget.selectionStart
            if (e.key === '@' && caret === e.currentTarget.selectionEnd && (caret === 0 || /\s/.test(draft[caret - 1] ?? ''))) {
              e.preventDefault()
              setGallery(false)
              setPicking(true)
            }
            // ↑ in an empty box brings back the last message, to change and send again.
            if (e.key === 'ArrowUp' && !draft && !photos.length && !documents.length && !streamId) {
              const last = thread.findLastIndex((turn) => turn.role === 'user')
              if (last !== -1) {
                e.preventDefault()
                editFrom(last)
              }
            }
          }}
          className={cx(BOX_TEXT, 'max-h-60 min-h-17 leading-[1.5]')}
        />
        {/* A + for what can go with the message, then what it may do; the model and Send at the end. */}
        <div className={BOX_FOOT}>
          <Menu
            label="Add to the message"
            placement="above"
            width="w-72"
            trigger={(props) => (
              <IconButton {...props} label="Add to the message">
                <Plus size={18} />
              </IconButton>
            )}
          >
            {(close) => (
              <>
                <MenuItem
                  icon={<LayoutTemplate size={16} />}
                  label="Report"
                  hint="A brief, a SWOT, study notes…"
                  onClick={() => {
                    close()
                    setPicking(false)
                    setGallery(true)
                  }}
                />
                <MenuItem
                  icon={<Layers size={16} />}
                  label="Tabs"
                  hint="To ask about, or research together"
                  onClick={() => {
                    close()
                    setGallery(false)
                    setPicking(true)
                  }}
                />
                <MenuItem
                  icon={<ImagePlus size={16} />}
                  label="Photos"
                  hint={
                    vision === false
                      ? `${model ?? 'This model'} doesn’t take photos`
                      : vision === null
                        ? 'This model may not take photos. If not, it says so'
                        : `Up to ${MAX_CHAT_IMAGES}. Or paste or drop them in the box`
                  }
                  disabled={vision === false || photos.length >= MAX_CHAT_IMAGES}
                  onClick={() => {
                    close()
                    photoInput.current?.click()
                  }}
                />
                <MenuItem
                  icon={<FileText size={16} />}
                  label="Documents"
                  hint="PDF, Word, Excel, PowerPoint or text"
                  disabled={documents.length >= MAX_ATTACHED_DOCUMENTS}
                  onClick={() => {
                    close()
                    documentInput.current?.click()
                  }}
                />
                <MenuItem
                  icon={<FolderOpen size={16} />}
                  label={folder ? 'Another folder' : 'Folder'}
                  hint="To read, sort and make files in"
                  onClick={() => {
                    close()
                    void pickFolder()
                  }}
                />
                {recentFolders
                  .filter((one) => one.path !== folder?.path)
                  .slice(0, 3)
                  .map((one) => (
                    // Each recent folder can be taken off the list with the X beside it (1.1.6).
                    <div key={one.path} className="group/recent relative">
                      <MenuItem
                        icon={<FolderClosed size={16} />}
                        label={one.name}
                        hint={one.path}
                        trailing={<span aria-hidden className="block w-5" />}
                        onClick={() => {
                          close()
                          void api().invoke('cowork:grant-recent', one.path).then(tookFolder)
                        }}
                      />
                      <IconButton
                        size="sm"
                        label={`Take ${one.name} off this list`}
                        className="absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-focus-within/recent:opacity-100 group-hover/recent:opacity-100"
                        onClick={() => {
                          void api().invoke('cowork:forget-recent', one.path)
                          setRecentFolders((current) => current.filter((other) => other.path !== one.path))
                        }}
                      >
                        <X size={14} />
                      </IconButton>
                    </div>
                  ))}
                <MenuSeparator />
                <MenuItem
                  icon={<Globe size={16} />}
                  label="Web search"
                  hint="For each message, with its sources"
                  trailing={webSearch ? <Check aria-label="On" size={16} className="shrink-0 text-accent" /> : undefined}
                  onClick={() => {
                    close()
                    setWebSearch(!webSearch)
                  }}
                />
              </>
            )}
          </Menu>
          <input
            ref={photoInput}
            type="file"
            hidden
            multiple
            accept="image/*"
            aria-label="Photos to send"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              void addPhotos(files)
            }}
          />
          <input
            ref={documentInput}
            type="file"
            hidden
            multiple
            accept={DOCUMENT_ACCEPT}
            aria-label="Documents to send"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              void addDocuments(files)
            }}
          />
          <PermissionPicker permission={permission} onChange={setPermission} />
          <ThinkingPicker effort={effort} onChange={setEffort} />
          {/* What's switched on shows in the foot, a press from off. */}
          {webSearch && (
            <Chip on title="Searches the web for each message. Press to turn it off." onClick={() => setWebSearch(false)} className="ml-1">
              <Globe aria-hidden size={14} />
              Web search
              <X aria-hidden size={14} />
            </Chip>
          )}
          <span className={BOX_GAP} />
          <ModelPicker
            model={model}
            onChanged={refreshStatus}
            // A project with a model of its own keeps it to itself; otherwise the box picks for every chat.
            project={inProject?.model ? { name: inProject.name, model: inProject.model, onPick: (picked) => void api().invoke('projects:update', inProject.id, { model: picked }).then(refreshProjects) } : undefined}
          />
          {/* Words on the buttons, rather than an arrow. */}
          {streamId ? (
            <Button size="sm" title="Stop (Esc)" onClick={() => void api().invoke('ai:cancel', streamId)} className={cx(ON_BOX, 'ml-auto shrink-0')}>
              <Square aria-hidden size={11} className="fill-current" />
              Stop
            </Button>
          ) : (
            <Button size="sm" variant="primary" title="Send (Enter)" disabled={!draft.trim() && photos.length === 0 && documents.length === 0} onClick={submit} className="ml-auto shrink-0">
              Send
            </Button>
          )}
        </div>
      </div>
      {messageSize}
      {!empty && <AiCaveat />}
    </div>
  )

  return (
    <div className="@container/assistant relative flex h-full">
      {listOpen && (view === 'code' ? <CodeSessions chats={chats} current={codeId} onDelete={deleteChat} onChanged={refreshChats} onBoard={() => setBoard(true)} head={<SidebarHead view={view} onView={setView} onHide={() => setListOpen(false)} />} /> : sidebar)}
      {codeOpened && (
        <div className={cx('relative min-w-72 flex-1 flex-col', view === 'code' ? 'flex' : 'hidden')}>
          {board && <SessionsBoard chats={chats} onClose={() => setBoard(false)} />}
          <CodeWorkspace
            sessions={chats}
            onShowBoard={() => setBoard(true)}
            onShowSessions={() => setListOpen(true)}
            name={chats.find((chat) => chat.id === codeId)?.name ?? null}
            chat={codeChat}
            onChat={onCodeChat}
            onList={refreshChats}
            initialTask={codeTask}
            seedOnly={codeSeedOnly}
            onInitialTaskTaken={takeCodeTask}
            leading={unfold || undefined}
          />
        </div>
      )}
      {view === 'chat' && <>
      <div className="@container/chat relative flex min-w-72 flex-1 flex-col @max-[35rem]/assistant:min-w-0">
        {/* A bar of its own, so the conversation scrolls under nothing. */}
        <div className="flex h-14 shrink-0 items-center gap-2 px-4">
          {unfold}
          {!section && temporary && !empty ? (
            // Said plainly at the top for as long as it lasts.
            <span className="flex h-9 items-center gap-2 px-2.5 text-ink-2" title="Not saved, and memory isn’t used. It’s gone when you start a new chat or close this tab.">
              <MessageCircleDashed aria-hidden size={16} className="shrink-0" />
              Temporary chat
            </span>
          ) : !section && openChat && !empty ? (
            // The page's heading, as the greeting is before anything's said. A real h1 would be drawn as large as one.
            <div role="heading" aria-level={1} className="flex min-w-0">
              <ChatTitle chat={openChat} projects={projects} busy={!!streamId} onChanged={refreshChats} onExport={exportChat} onExportPdf={exportChatPdf} onDelete={() => deleteChat(openChat.id)} onOpenProject={(id) => showSection('projects', id)} />
            </div>
          ) : /* The project this chat is in, a step back to its page. */ (
            !section && chatProject && projectName && (
            <button type="button" onClick={() => showSection('projects', chatProject)} title="Open the project" className="flex h-9 min-w-0 items-center gap-2 rounded-md px-2.5 text-ink-2 transition-colors hover:bg-hover">
              <FolderClosed aria-hidden size={16} className="shrink-0" />
              <span className="max-w-48 truncate">{projectName}</span>
            </button>
            )
          )}
          <span className="min-w-0 flex-1" />
        </div>
        {section === 'projects' ? (
          <ProjectsView projects={projects} chats={chats} open={openProject} onOpen={(id) => showSection('projects', id)} onStartChat={startInProject} onChanged={() => (refreshProjects(), refreshChats())} />
        ) : section === 'artifacts' ? (
          <ArtifactsView projects={projects} />
        ) : empty ? (
          <div className="sc-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
            {/* Up from the middle, so what's under the box has room without pushing it off screen. */}
            <div className="my-auto flex flex-col pt-2 pb-[10vh]">
              <header className="mx-auto flex w-full max-w-196 flex-col gap-2 px-8 pb-6">
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-3">
                  <h1>{temporary ? 'Temporary chat' : greeting()}</h1>
                  {/* Before the first message only: a chat can't turn temporary once it's been kept. */}
                  {!chatProject && (
                    <Button
                      aria-label={temporary ? 'Keep this chat after all' : 'Temporary chat: not saved, memory off'}
                      title={temporary ? undefined : 'Not saved, and memory isn’t used'}
                      aria-pressed={temporary}
                      onClick={() => {
                        setTemporary(!temporary)
                        focusBox()
                      }}
                    >
                      <MessageCircleDashed aria-hidden size={18} />
                      {temporary ? 'Keep it' : 'Temporary'}
                    </Button>
                  )}
                </div>
                {temporary && <p className="max-w-[68ch] text-ink-2">Not saved to your chats, and memory isn’t used or added to. It’s gone when you start a new chat or close this tab.</p>}
              </header>
              {composer}
              {status?.ready && !gallery && !picking && (
                <div className="mx-auto flex w-full max-w-196 flex-col px-8 pt-1">
                  <ChatStart
                    loadTabs={loadTabs}
                    picked={research}
                    onReport={() => setGallery(true)}
                    onCode={() => setView('code')}
                    onResearch={() => {
                      setPreset(REPORT_PRESETS.find((candidate) => candidate.id === 'brief') ?? null)
                      setPicking(true)
                    }}
                    onStarter={(text) => {
                      setDraft(text)
                      focusBox()
                    }}
                    folder={folder?.name ?? null}
                    onFolderStarter={(text) => {
                      // A folder job needs its folder first; the words wait in the box for a look before sending.
                      const ready = folderRef.current ? Promise.resolve(true) : pickFolder()
                      void ready.then((ok) => {
                        if (!ok) return
                        setDraft(text)
                        focusBox()
                      })
                    }}
                    onAskTab={(tab, summarise) => {
                      const picked = research.includes(tab.id) ? research : [...research, tab.id].slice(-MAX_MENTIONED_TABS)
                      researchRef.current = picked
                      setResearch(picked)
                      if (summarise) send('Summarise this page in a few short points.', [])
                      else focusBox()
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="relative flex min-h-0 flex-1 flex-col">
            <div ref={logRef} role="log" aria-label="Conversation" className="sc-scroll-quiet relative min-h-0 flex-1 overflow-y-auto">
              <div className={cx(LOG, 'mx-auto flex max-w-196 flex-col gap-8 px-8 pt-4 pb-10 @max-[30rem]/chat:px-4')}>
                {thread.map((turn, index) => {
                  const newest = index === thread.length - 1
                  const streaming = streamId !== null && newest
                  return turn.role === 'user' ? (
                    <div key={index} data-turn={index} className={cx(ASKED, 'group/ask -mb-5 ml-16 flex flex-col items-end gap-1 self-end @max-[30rem]/chat:ml-6')}>
                      <SentDocuments content={turn.content} />
                      <SentPhotos photos={turn.images} count={turn.pictures} />
                      <SentText text={shownMessage(turn.content)} className={SAID} />
                      <div className={cx(UNDER_MESSAGE, 'opacity-0 group-focus-within/ask:opacity-100 group-hover/ask:opacity-100')}>
                        <CopyReply text={shownMessage(turn.content)} label="Copy message" />
                        {!streamId && (
                          <IconButton size="sm" label="Edit this message" onClick={() => editFrom(index)}>
                            <Pencil size={14} />
                          </IconButton>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div key={index} data-turn={index} data-reply className={cx(REPLY, 'group/reply flex flex-col gap-2')}>
                      <h2 className="sr-only">scAI</h2>
                      {/* The box names the model, so a reply only does when another one wrote it. */}
                      {turn.model && turn.model !== model && (
                        <p className="truncate text-sm text-ink-2" title="The model that wrote this reply">
                          {turn.model}
                        </p>
                      )}
                      {turn.notice === 'apps' && <AppsNotice onTurnOff={() => void api().invoke('browser:open', APPS_SETTING_ADDRESS)} />}
                      {turn.thinking?.trim() && <ReasoningBlock text={turn.thinking} live={streaming && !turn.content} />}
                      {turn.plan && <PlanCard steps={turn.plan} working={streaming} tokens={turn.tokens} />}
                      {turn.outputs && (
                        <OutputsCard
                          outputs={turn.outputs}
                          working={streaming}
                          actions={coworkActions}
                          onUndone={(outputs) => {
                            const next = turnsRef.current.map((one, at) => (at === index ? { ...one, outputs } : one))
                            setTurns(next)
                            saveChat(toSave(next))
                          }}
                        />
                      )}
                      {turn.steps && turn.steps.length > 0 && <ToolSteps steps={turn.steps} working={streaming && !turn.content} />}
                      {turn.content && (
                        <ReplyContent
                          text={turn.content}
                          onOpenLink={openLink}
                          onOpenReport={showReport}
                          openReport={report}
                          streaming={streaming}
                          fileChanges={changes.get(index)}
                          onOpenFile={(change) => change.version && showFile(change.version)}
                          openFile={file}
                          sources={turn.sources}
                          onOpenSource={openSource}
                          onRetry={newest && status?.ready ? retry : undefined}
                          onAnswer={newest && status?.ready && !streaming ? send : undefined}
                        />
                      )}
                      {newest && approval && <ApprovalCard text={approval.text} reason={approval.reason} always={approval.always} onAnswer={answerApproval} />}
                      {/* While it waits on the person's answer, nothing says it's thinking. */}
                      {streaming && turn.retrying && <Thinking label={retryText(turn.retrying)} />}
                      {!turn.content && !turn.error && !(streaming && turn.retrying) && (streaming ? !(newest && approval) && <Thinking /> : <p className="text-ink-2">{turn.note ?? 'No reply came back.'}</p>)}
                      {turn.error &&
                        (turn.network ? (
                          <AiNetworkHelp
                            message={turn.error}
                            loadHasVpn={loadHasVpn}
                            useVpn={() => api().invoke('vpn:use-default')}
                            onRetry={retry}
                            onOpenVpn={() => void api().invoke('browser:open', 'sc://vpn/')}
                          />
                        ) : (
                          <ReplyError message={turn.error} onRetry={newest && status?.ready ? retry : undefined} />
                        ))}
                      {turn.content && turn.note && (
                        <p className="flex items-center gap-3 text-ink-2">
                          {turn.note}
                          {turn.note === CUT_OFF && newest && !streaming && status?.ready && (
                            <Button size="sm" onClick={() => send(CONTINUE_PROMPT, [], [], turn.via)}>
                              Continue
                            </Button>
                          )}
                        </p>
                      )}
                      {!streaming && turn.content && (() => {
                        const offered = splitRemember(turn.content)
                        const question = turns.slice(0, index).findLast((one) => one.role === 'user')?.content ?? null
                        return (
                          <>
                            {offered.remember && !remembered[index] && (
                              <RememberOffer
                                text={offered.remember}
                                onAnswer={(keep) => {
                                  const settle = (as: 'kept' | 'dismissed' | 'full') => setRemembered((current) => ({ ...current, [index]: as }))
                                  if (keep) void api().invoke('memory:add', offered.remember!).then((note) => settle(note ? 'kept' : 'full'))
                                  else settle('dismissed')
                                }}
                              />
                            )}
                            {offered.remember && remembered[index] === 'kept' && <p className="text-sm text-ink-2">Remembered. Change it in AI setup, under Memory.</p>}
                            {offered.remember && remembered[index] === 'full' && <p className="text-sm text-danger">{MEMORY_FULL}</p>}
                            <div className={cx(UNDER_MESSAGE, '-ml-1.5', !newest && 'opacity-0 group-focus-within/reply:opacity-100 group-hover/reply:opacity-100')}>
                              <CopyReply text={offered.text} />
                              <SaveNoteReply onSave={() => api().invoke('notes:save', noteMarkdown(offered.text, { question, page: null, date: new Date() }), question ?? turn.pageTitle ?? 'Answer')} />
                              <SpeakReply id={`page:${chatId.current ?? 'new'}:${index}`} text={offered.text} />
                              {newest && status?.ready && !turn.error && <RetryMenu current={turn.model ?? model ?? null} onRetry={retryWith} />}
                              {newest && !streamId && (
                                <IconButton
                                  size="sm"
                                  label="Continue in Terra Code"
                                  onClick={() => {
                                    setCodeSeedOnly(true)
                                    setCodeTask(codeHandoffTask(turnsRef.current, shownMessage))
                                    setView('code')
                                  }}
                                >
                                  <SquareTerminal size={14} />
                                </IconButton>
                              )}
                              {/* A new chat that starts with the conversation up to here, to try another way without losing this one. */}
                              {!streamId && !temporary && (
                                <IconButton size="sm" label="Branch into a new chat" onClick={() => void branchFrom(index)}>
                                  <GitBranch size={14} />
                                </IconButton>
                              )}
                            </div>
                          </>
                        )
                      })()}
                    </div>
                  )
                })}
              </div>
            </div>
            <ScrollToEnd log={logRef} watch={turns} />
            <QuoteSelection
              log={logRef}
              onQuote={(quote) => {
                setDraft((current) => (current.trim() ? `${current.trimEnd()}\n\n${quote}` : quote))
                boxRef.current?.focus()
              }}
            />
            </div>
            {composer}
          </>
        )}
      </div>
      {!section && drafting && reportDraft && (
        <ReportPane report={reportDraft} versions={[]} onSelect={() => undefined} busy save={saveReport} onClose={() => setDraftHidden(true)} width={reportWidth} onWidth={setReportWidth} onWidthCommit={(next) => void api().invoke('settings:set', { reportWidth: next })} />
      )}
      {!section && report && !drafting && (
        <ReportPane
          report={report}
          versions={reportVersions(thread, report.title)}
          onSelect={setReport}
          onRevise={status?.ready ? (change) => send(reviseReportPrompt(report.title, change)) : undefined}
          busy={streamId !== null}
          save={saveReport}
          onClose={() => setReport(null)}
          sources={reportTurn === -1 ? undefined : thread[reportTurn]!.sources}
          onOpenSource={openSource}
          onEdit={reportTurn === -1 ? undefined : editReport}
          design={designs[report.title] ?? null}
          onDesign={pickDesign}
          onAsk={status?.ready ? askReport(report) : undefined}
          quizMemory={quizMemory}
          loadHighlights={loadHighlights}
          speakerNotes={!!status?.ready}
          loadNotes={status?.ready ? loadNotes : undefined}
          onSaveTemplate={(name) =>
            api()
              .invoke('presets:save', templateFrom(report, name))
              .then((list) => {
                setCustomPresets(list)
                return `Saved “${name}” to Make a report`
              })
          }
          width={reportWidth}
          onWidth={setReportWidth}
          onWidthCommit={(next) => void api().invoke('settings:set', { reportWidth: next })}
        />
      )}
      {!section && file && !drafting && (
        <CodePane
          files={files}
          file={file}
          onSelect={setFile}
          onRevise={status?.ready ? (change) => send(reviseFilePrompt(file.name, file.content, change)) : undefined}
          busy={streamId !== null}
          preview={previewFile}
          save={saveFile}
          keep={(name, content) => api().invoke('mini-apps:keep', name, content)}
          onClose={() => setFile(null)}
          width={reportWidth}
          onWidth={setReportWidth}
          onWidthCommit={(next) => void api().invoke('settings:set', { reportWidth: next })}
        />
      )}
      </>}
    </div>
  )
}

const loadHasVpn = () => api().invoke('vpn:state').then((state) => (state.installed ? state.connections.length > 0 : ('removed' as const)))
