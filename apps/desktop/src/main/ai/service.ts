import { session, type WebContents } from 'electron'
import { Agent } from './agent'
import { AiError, ASK_TOOL, ASK_TOOL_PROMPT, type ChatEffort, type ChatMessage, createProvider, type ToolOutput, historyQueryPrompt, MAX_PAGE_CHARS, parseHistoryQuery, REPORT_TOOL, REPORT_TOOL_PROMPT, SYSTEM_PROMPT, trimPage, withContext, WORKSPACE_PROMPT, type FetchLike, type HistoryQuery, type PageContext, type Provider, type ToolUse } from '@scbrowser/ai'
import { chatPermission, CONTINUE_PROMPT, REPAIR_PROMPT, shownMessage, splitDocuments, DOCUMENTS_PROMPT, MAX_APP_ACTIONS, visionGuess, ruleCovers, CHAT_COMPACT_PROMPT, estimateCost, REMEMBER_INSTRUCTIONS, localDay, memoryPrompt, replyStylePrompt, effectiveUrl, QUESTION_FENCE, QUESTION_INSTRUCTIONS, MAX_MENTIONED_TABS, type AssistantEvent, type AssistantMessage, type AssistantRequest, type CoderCloudModel, type CoderModelChoice, type CoderStatus, type CoderStyle, type CoworkFolder, type ModelRef, type ReplyStyle } from '@scbrowser/shared'
import { extractContext, UnreadablePdfError } from './pageText'
import { readResult, webContext } from './webSearch'
import { Coder, git, type CoderBrowserHost, type CoderGithubHost, type CoderMcpHost } from './coder'
import { parsePdf } from './pdfText'
import { devContainerAvailable, sandboxAvailable, type SandboxMode } from './coderTools'
import type { CoderTrust } from './coderTrust'
import { reportCallText } from './reportCall'
import { isNetworkError, pause, retryIn, retryReason, withRetries } from './retry'
import { APP_TOOL_NAMES, appsAbsentPrompt, chatToolKind, chatToolsPrompt, ChatTools, HOSTED_APPS_NOTE, keepNewestPictures, KEEP_GOING, LAST_ROUND_NOTE, MAX_CHAT_TOOL_ROUNDS_EVER, NO_TOOLS_APPS_NOTE, MAX_CHAT_TOOL_ROUNDS, roundLimitNote, type ChatBrowserHost, type ChatToolContext, type ChatToolHost } from './chatTools'
import { CoderLsp } from './coderLsp'
import { CoderCheckpoints, CoderSnapshots } from './coderStorage'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { transcribe, voiceRoute } from './voice'
import type { AiStore } from './store'
import { AI_PARTITION, fitTools } from './hostedFeatures'

const MAX_OUTPUT_TOKENS = 16_000
const TASK_OUTPUT_TOKENS = 4_000
/** Endings that come of the reply itself, where asking again would only cost the same again. */
const FULL_STOPS = new Set(['length', 'max_tokens', 'content_filter', 'refusal'])
const EMPTY_REPLY = 'The model sent back nothing. Try again in a moment.'

export { AI_PARTITION }

const aiFetch: FetchLike = (input, init) => session.fromPartition(AI_PARTITION).fetch(input as string, init)

export function errorDetails(error: unknown): { message: string; network?: true } {
  const network = isNetworkError(error)
  const message = error instanceof AiError ? error.message : network ? "Couldn't reach the AI service." : 'Something went wrong with that request.'
  return network ? { message, network: true } : { message }
}

export class AiService {
  private readonly running = new Map<string, AbortController>()
  /** Models that turned down a request carrying tools, which then go without for the session. */
  private readonly noReportTool = new Set<string>()
  /** Agent mode shows its plan first (Settings > AI). */
  private agentPlanFirst: () => boolean = () => false
  private readonly agent = new Agent({
    chat: (messages, system, signal, onRetry) => withRetries(() => this.collect(this.chatRef(), system, messages, signal), signal, (error, seconds) => onRetry?.({ why: retryReason(error, this.providerName(this.chatRef())), seconds })),
    isSiteOff: (url) => URL.canParse(url) && this.store.disabledHosts().includes(new URL(url).host),
    planFirst: () => this.agentPlanFirst()
  })

  constructor(
    private readonly store: AiStore,
    private readonly contentsFor: (tabId: number) => WebContents | undefined,
    private readonly tabIdOf: (contents: WebContents) => number | null = () => null,
    /** Where Terra Code keeps checkpoints, and whether it may. Absent for background work. */
    coderHome?: CoderHome,
    /** Memory is on: notes go with every chat, and (unless turned off) the model may suggest one more. */
    private readonly memoryOn: () => boolean | 'suggest' = () => false,
    /** How replies in Chat are written: see `REPLY_STYLES`. */
    private readonly replyStyle: () => ReplyStyle = () => 'normal'
  ) {
    if (coderHome?.agentPlanFirst) this.agentPlanFirst = coderHome.agentPlanFirst
    this.appsNotice = coderHome?.appsNotice ?? null
    const checkpoints = coderHome && new CoderCheckpoints(join(coderHome.dir, 'checkpoints'))
    const snapshots = coderHome && new CoderSnapshots(join(coderHome.dir, 'snapshots'))
    void checkpoints?.prune()
    void snapshots?.prune()
    const searchWeb = async (query: string) => {
      const pages = await webContext(query, (url) => this.siteOff(url))
      if (pages.length === 0) return 'No results.'
      return pages.map((page, index) => `[${index + 1}] ${page.title}\n${page.url}\n${page.text.slice(0, 5000)}`).join('\n\n')
    }
    const readUrl = async (url: string) => {
      if (this.siteOff(url)) return 'AI is turned off for that site, so it was not read.'
      const page = await readResult({ url, title: url })
      return page ? `${page.title}\n${page.url}\n\n${page.text}` : "That page couldn't be read as text."
    }
    const chatFolder = () => coderHome?.folder?.() || homedir()
    const trust = coderHome?.trust
    const browser = coderHome?.chatBrowser
    this.chatTools = coderHome
      ? new ChatTools({
          mcp: coderHome.mcp,
          folder: chatFolder,
          webSearch: searchWeb,
          readUrl,
          screenshot: (tabId) => this.screenshot(tabId),
          isSiteOff: (url) => this.siteOff(url),
          ...(coderHome.apps ? { apps: coderHome.apps } : {}),
          ...(coderHome.cowork ? { cowork: coderHome.cowork } : {}),
          ...(coderHome.history ? { history: coderHome.history, historyAllowed: coderHome.historyAllowed } : {}),
          ...(browser ? { browser, actOnPage: (tabId: number, task: string, context: ChatToolContext) => this.actOnPage(browser, tabId, task, context) } : {}),
          // The rules Terra Code keeps for the folder the chat's MCP servers come from.
          ...(trust
            ? {
                mcpRule: (name: string) => {
                  const rules = trust.rules(chatFolder())
                  if (rules.deny.some((rule) => ruleCovers(rule, name))) return 'deny' as const
                  return rules.allow.some((rule) => ruleCovers(rule, name)) ? ('allow' as const) : null
                }
              }
            : {})
        })
      : null
    this.coder = new Coder({
      chat: (messages, system, signal, options) => this.collect(this.coderRef(options?.model), system, messages, signal, MAX_OUTPUT_TOKENS, options?.onText, undefined, options),
      native: {
        available: (model) => {
          const chat = model ?? this.store.roles().chat
          const provider = chat && this.store.provider(chat.providerId)
          // scTerra AI's server says whether it takes tools (from 1.1.6's Worker on); until it has, Terra Code uses text.
          return !!provider && (!provider.hosted || !!this.store.hostedFeatures()?.tools)
        },
        chat: async (messages, system, tools, signal, options) => {
          const ref = this.coderRef(options?.model)
          const stream = (await this.provider(ref.providerId)).chat({ model: ref.model, system, messages, maxTokens: MAX_OUTPUT_TOKENS, signal, tools: this.store.provider(ref.providerId)?.hosted ? fitTools(tools, this.store.hostedFeatures()) : tools, ...(options?.effort ? { effort: options.effort } : {}), ...(options?.reasoning ? { reasoning: true } : {}) })
          let text = ''
          let thought = ''
          let blocks: unknown[] | undefined
          const uses: ToolUse[] = []
          for await (const event of stream) {
            if (event.type === 'text') {
              text += event.text
              options?.onText?.(text)
            } else if (event.type === 'reasoning') {
              thought += event.text
              options?.onReasoning?.(thought)
            } else if (event.type === 'blocks') blocks = event.blocks
            else if (event.type === 'tool') uses.push(event.use)
            else if (event.type === 'usage') {
              this.store.addUsage(ref.providerId, ref.model, event.inputTokens, event.outputTokens)
              options?.onUsage?.(event.inputTokens, event.outputTokens)
            }
          }
          return { text, uses, ...(blocks ? { blocks } : {}) }
        }
      },
      webFetch: async (url) => {
        if (URL.canParse(url) && this.store.disabledHosts().includes(new URL(url).host)) return 'AI is turned off for that site, so it was not read.'
        const page = await readResult({ url, title: url })
        return page ? `${page.title}\n${page.url}\n\n${page.text}` : "That page couldn't be read as text."
      },
      readPdf: async (bytes) => (await parsePdf(bytes))?.text ?? null,
      ...(coderHome ? { trust: coderHome.trust, home: coderHome.dir, sandbox: coderHome.sandbox, autoCompact: coderHome.autoCompact, autoCheck: coderHome.autoCheck, autoFormat: coderHome.autoFormat, mcp: coderHome.mcp, browser: coderHome.browser, showReasoning: coderHome.showReasoning, budget: coderHome.budget, style: coderHome.style, lspProblems: coderHome.lspProblems, lsp: new CoderLsp(), ...(coderHome.notify ? { notify: coderHome.notify } : {}), ...(coderHome.extraDirs ? { extraDirs: coderHome.extraDirs } : {}), ...(coderHome.worktreeProject ? { worktreeProject: coderHome.worktreeProject } : {}), ...(coderHome.github ? { github: coderHome.github } : {}), ...(coderHome.apps ? { apps: coderHome.apps } : {}) } : {}),
      agentModel: () => (coderHome?.agentModel?.() === 'quick' ? (this.store.roles().fast ?? null) : null),
      webSearch: async (query) => {
        const isSiteOff = (url: string) => URL.canParse(url) && this.store.disabledHosts().includes(new URL(url).host)
        const pages = await webContext(query, isSiteOff)
        if (pages.length === 0) return 'No results.'
        return pages.map((page, index) => `[${index + 1}] ${page.title}\n${page.url}\n${page.text.slice(0, 5000)}`).join('\n\n')
      },
      ...(checkpoints && snapshots ? { checkpoints, snapshots, keepOnDisk: coderHome.keep } : {})
    })
  }

  private async provider(id: string): Promise<Provider> {
    const config = this.store.provider(id)
    if (!config) throw new AiError('not-found', 'That provider no longer exists.')
    return createProvider({ config, secret: await this.store.secret(id), fetch: aiFetch })
  }

  async models(id: string): Promise<{ models: string[]; error: string | null }> {
    const manual = this.store.provider(id)?.models ?? []
    try {
      const listed = await (await this.provider(id)).listModels()
      return { models: [...new Set([...manual, ...listed])], error: null }
    } catch (error) {
      return { models: manual, error: error instanceof AiError ? error.message : "Couldn't list models." }
    }
  }

  /** A task from the command line (`scterra code …`), waiting for Terra Code to open. */
  private pendingCode: string | null = null

  setPendingCode(task: string): void {
    this.pendingCode = task
  }

  takePendingCode(): { task: string } | null {
    const task = this.pendingCode
    this.pendingCode = null
    return task === null ? null : { task }
  }

  /** A question from the address bar, waiting for the assistant page to load. */
  private pendingPrompt: string | null = null

  setPendingPrompt(text: string): void {
    this.pendingPrompt = text
  }

  takePendingPrompt(): string | null {
    const text = this.pendingPrompt
    this.pendingPrompt = null
    return text
  }

  /** The session's own model if it still exists, else the assistant's. */
  private coderRef(model?: ModelRef | null): ModelRef {
    if (model && this.store.provider(model.providerId)) return model
    return this.chatRef()
  }

  /** Models Terra Code can be switched to: each provider's known models, listed once. */
  async coderModels(): Promise<CoderModelChoice[]> {
    const roles = Object.values(this.store.roles()).filter((ref): ref is ModelRef => !!ref)
    const choices: CoderModelChoice[] = []
    for (const provider of this.store.providers()) {
      const listed = await Promise.race([this.models(provider.id).then((found) => found.models), new Promise<string[]>((done) => setTimeout(() => done([]), 4000))])
      const names = [...new Set([...roles.filter((ref) => ref.providerId === provider.id).map((ref) => ref.model), ...provider.models, ...listed])].slice(0, 80)
      for (const model of names) choices.push({ providerId: provider.id, providerName: provider.name, model })
    }
    return choices
  }

  /**
   * Where a cloud run reaches the session's model, and the secret it needs there (the key and any
   * headers, as JSON), which goes to GitHub as a repository secret. Models on this computer can't
   * be reached from the cloud.
   */
  async cloudModel(model?: ModelRef | null, where: 'github' | 'server' = 'github'): Promise<{ model: CoderCloudModel; secret: string | null }> {
    const ref = this.coderRef(model)
    const config = this.store.provider(ref.providerId)
    if (!config) throw new AiError('not-found', 'That provider no longer exists.')
    // Tests use a stand-in model on this computer, which a real cloud run couldn't reach. A server
    // of the person's own may well share their network, so only this computer itself is out of reach.
    const unreachable = where === 'server' ? /^https?:\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0)/i : /^https?:\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0|192\.168\.|10\.)/i
    if (process.env.SCB_E2E !== '1' && unreachable.test(config.baseUrl)) throw new AiError('bad-request', where === 'server' ? `${config.name} runs on this computer, so your server can't reach it. Choose another model for this session.` : `${config.name} runs on this computer or its network, so the cloud can't reach it. Choose another model for this session.`)
    const secret = config.hosted ? null : await this.store.secret(ref.providerId)
    const needsKey = !!secret && (secret.apiKey !== '' || Object.keys(secret.headers).length > 0)
    return { model: { protocol: config.protocol, baseUrl: config.baseUrl, model: ref.model, needsKey, firstParty: config.firstParty, name: config.hosted ? 'scTerra AI' : config.name }, secret: needsKey ? JSON.stringify(secret) : null }
  }

  /** A chat's messages summed up by its own model, for /compact. Only the words go: no page, no pictures. */
  /** Whether the microphone button can work, and whose service would hear the recording. */
  voiceStatus(): { available: boolean; service: string | null } {
    const route = voiceRoute(this.store)
    return { available: !!route, service: route?.label ?? null }
  }

  /** A recording (WAV, base64) as text, through the provider `voiceStatus` named. */
  async transcribe(wavBase64: string): Promise<string> {
    const route = voiceRoute(this.store)
    if (!route) throw new Error('Speech needs an OpenAI, Gemini or Groq key, or a local Whisper server, in AI setup.')
    return transcribe(route, wavBase64, await this.store.secret(route.provider.id), aiFetch as typeof fetch)
  }

  async compactChat(messages: AssistantMessage[]): Promise<string> {
    const ref = this.chatRef()
    const transcript = messages
      .map((message) => `${message.role === 'user' ? 'Person' : 'Assistant'}: ${message.content}`)
      .join('\n\n')
      .slice(-300_000)
    const summary = (await withRetries(() => this.collect(ref, CHAT_COMPACT_PROMPT, [{ role: 'user', content: `<conversation>\n${transcript}\n</conversation>\n\nSum this conversation up.` }], undefined, TASK_OUTPUT_TOKENS), undefined)).trim()
    if (!summary) throw new AiError('server', 'The model sent back no summary. Try again.')
    return summary
  }

  /** What the person calls the service a model is on. */
  private providerName({ providerId }: ModelRef): string {
    return this.store.provider(providerId)?.name ?? 'the AI service'
  }

  private chatRef(): ModelRef {
    const chat = this.store.roles().chat
    if (!chat) throw new AiError('not-found', 'Choose a model in AI setup first.')
    return chat
  }

  /** Agentic coding (beta), on the chat model. Long replies, as it writes whole files. */
  readonly coder: Coder
  /** The web, a look at the shared tab, and MCP servers, for the chat. Absent for background work. */
  private readonly chatTools: ChatTools | null
  private readonly appsNotice: CoderHome['appsNotice'] | null

  async coderStatus(folder: string): Promise<CoderStatus> {
    const chat = this.store.roles().chat
    const provider = chat && this.store.provider(chat.providerId)
    const status = this.store.status()
    const isGit = folder ? (await git(folder, ['rev-parse', '--is-inside-work-tree'])) === 'true' : false
    const branch = isGit ? await git(folder, ['rev-parse', '--abbrev-ref', 'HEAD']) : null
    return { folder: folder || null, ready: status.ready, model: status.model, providerName: status.providerName, hosted: !!provider?.hosted, running: this.coder.running, git: isGit, branch: branch && branch !== 'HEAD' ? branch : null, sandboxAvailable: sandboxAvailable(), devContainer: devContainerAvailable(folder || null) }
  }

  private async collect(ref: ModelRef, system: string, messages: ChatMessage[], signal?: AbortSignal, maxTokens = TASK_OUTPUT_TOKENS, onText?: (text: string) => void, onStop?: (reason: string | null) => void, extra: { onUsage?: (input: number, output: number) => void; effort?: ChatEffort | null; reasoning?: boolean; onReasoning?: (text: string) => void } = {}): Promise<string> {
    let text = ''
    let thought = ''
    const stream = (await this.provider(ref.providerId)).chat({ model: ref.model, system, messages, maxTokens, signal, ...(extra.effort ? { effort: extra.effort } : {}), ...(extra.reasoning ? { reasoning: true } : {}) })
    for await (const event of stream) {
      if (event.type === 'text') {
        text += event.text
        onText?.(text)
      }
      if (event.type === 'reasoning' && extra.onReasoning) {
        thought += event.text
        extra.onReasoning(thought)
      }
      if (event.type === 'usage') {
        this.store.addUsage(ref.providerId, ref.model, event.inputTokens, event.outputTokens)
        extra.onUsage?.(event.inputTokens, event.outputTokens)
      }
      if (event.type === 'stop') onStop?.(event.reason)
    }
    return text
  }

  /** A single request for a background job, on the quick model if one is set. */
  complete(system: string, user: string): Promise<string> {
    return this.collect(this.store.roles().fast ?? this.chatRef(), system, [{ role: 'user', content: user }])
  }

  /** Whether the chat model is scTerra AI, or null when none is chosen. */
  chatIsHosted(): boolean | null {
    const chat = this.store.roles().chat
    const provider = chat && this.store.provider(chat.providerId)
    return provider ? !!provider.hosted : null
  }

  /** A longer single request on the chat model, for briefs. */
  async write(system: string, user: string, maxTokens: number, signal?: AbortSignal): Promise<string> {
    // A model that thinks first can spend its whole allowance before writing a word, and the reply
    // comes back empty. That gets one more go with the most room there is.
    let stop: string | null = null
    for (const budget of [...new Set([maxTokens, MAX_OUTPUT_TOKENS])]) {
      const text = await this.collect(this.chatRef(), system, [{ role: 'user', content: user }], signal, budget, undefined, (reason) => (stop = reason))
      if (text.trim()) return text
      if (signal?.aborted) break
    }
    throw new AiError('server', stop === 'length' || stop === 'max_tokens' ? 'The model ran out of room while thinking and wrote nothing. Try again, or choose another model in AI setup.' : 'The AI sent back nothing. Try again in a moment.')
  }

  /** Only the search itself goes to the AI, never the person's history. */
  async parseHistorySearch(query: string): Promise<HistoryQuery | null> {
    return parseHistoryQuery(await this.complete(historyQueryPrompt(localDay(Date.now())), query))
  }

  private siteOff(url: string): boolean {
    return URL.canParse(url) && this.store.disabledHosts().includes(new URL(effectiveUrl(url)).host)
  }

  /** The tab as the person sees it, as a JPEG no wider than 1280, for models that can look. */
  private async screenshot(tabId: number): Promise<string | null> {
    const contents = this.contentsFor(tabId)
    if (!contents || contents.isDestroyed() || this.siteOff(contents.getURL())) return null
    const image = await contents.capturePage().catch(() => null)
    if (!image || image.isEmpty()) return null
    const { width } = image.getSize()
    const shown = width > 1280 ? image.resize({ width: 1280, quality: 'good' }) : image
    return `data:image/jpeg;base64,${shown.toJPEG(80).toString('base64')}`
  }

  answerApproval(approvalId: string, allow: boolean, always = false): void {
    if (!this.chatTools?.answer(approvalId, allow && always ? 'always' : allow)) this.agent.answer(approvalId, allow)
  }

  /**
   * Agent mode on a tab, for the chat's act_on_page. Its steps and the approvals it asks for show in
   * the chat as they happen; what it says at the end goes back to the model as the tool's result.
   */
  private async actOnPage(browser: ChatBrowserHost, tabId: number, task: string, context: ChatToolContext): Promise<string> {
    const contents = await browser.page(tabId)
    if (!contents || contents.isDestroyed()) return "That tab couldn't be opened to work in. It may have closed."
    const said: string[] = []
    await this.agent.run(context.streamId, task, contents, (event) => {
      if (event.type === 'text') said.push(event.text)
      else if (event.type === 'step' || event.type === 'approval' || event.type === 'retrying') context.emit(event)
    }, context.signal, { auto: context.permission === 'full' ? 'full' : context.permission === 'auto' })
    return said.join('\n').trim() || 'The agent stopped without saying what it did.'
  }

  async runAgent(streamId: string, goal: string, tabId: number, emit: (event: AssistantEvent) => void): Promise<void> {
    const controller = new AbortController()
    this.running.set(streamId, controller)
    try {
      const contents = this.contentsFor(tabId)
      if (!contents) throw new AiError('not-found', 'That tab has closed.')
      // Act on page can still be on when the person moves to one of scTerra's own pages (Passwords, Settings, a file):
      // those are never read to a model or worked in, whatever the panel sends.
      if (!/^https?:/i.test(contents.getURL())) throw new AiError('bad-request', 'The assistant can only act on web pages, not on scTerra’s own pages or files.')
      await this.agent.run(streamId, goal, contents, emit, controller.signal)
      emit({ streamId, type: 'done', stopReason: controller.signal.aborted ? 'cancelled' : null })
    } catch (error) {
      if (controller.signal.aborted) emit({ streamId, type: 'done', stopReason: 'cancelled' })
      else emit({ streamId, type: 'error', ...errorDetails(error) })
    } finally {
      this.running.delete(streamId)
    }
  }

  cancel(streamId: string): void {
    this.running.get(streamId)?.abort()
  }

  /** `files` is set by the main process, for sc://assistant only, never by what the page sends. */
  async send(streamId: string, request: AssistantRequest, emit: (event: AssistantEvent) => void, { files = false, project = null, projectModel = null, projectStyle = null, chatTab = null, folder = null, before }: { files?: boolean; /** The project's own words, added after the usual instructions. */ project?: string | null; /** What the project's chats use in place of the usual model and style. */ projectModel?: ModelRef | null; projectStyle?: ReplyStyle | null; /** The tab the chat is in, which its tools leave open. */ chatTab?: number | null; /** The folder the person handed this chat, resolved by the main process from its id. */ folder?: CoworkFolder | null; /** Waits first, such as for sleeping tabs to load so they can be read. */ before?: () => Promise<unknown> } = {}): Promise<void> {
    const controller = new AbortController()
    this.running.set(streamId, controller)
    // Getting ready can wait on others for a long time (an MCP server gets 90 seconds to start): Stop ends the reply all the same.
    const unlessStopped = <T>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true }))])
    try {
      // Registered first, so Stop counts while tabs wake (up to 15 seconds), not only once the reply begins.
      if (before) await Promise.race([before(), new Promise((resolve) => controller.signal.addEventListener('abort', resolve, { once: true }))])
      if (controller.signal.aborted) return emit({ streamId, type: 'done', stopReason: 'cancelled' })
      // Retry with another model names one for this reply; it must be a provider that's set up (1.1.7).
      // Then the chat's project, if it has one of its own; a model whose provider has gone gives way to the usual one.
      const chat = [request.model, projectModel].find((ref) => ref && this.store.provider(ref.providerId)) ?? this.store.roles().chat
      if (!chat) throw new AiError('not-found', 'Choose a model in AI setup first.')
      const provider = await this.provider(chat.providerId)
      // A page that hangs, a PDF being recognised or a slow search can hold this up for minutes.
      const pages = await unlessStopped(this.readPages(request, streamId, emit)).catch((error: unknown) => {
        if (error instanceof UnreadablePdfError) throw new AiError('bad-request', error.message)
        throw error
      })
      // Stopped while pages were read or the web searched: the chat waits for done to stop streaming.
      if (controller.signal.aborted) return emit({ streamId, type: 'done', stopReason: 'cancelled' })
      // The first message after apps came on by default says so once, with a way to turn them off.
      if (request.notices && this.appsNotice?.due()) {
        this.appsNotice.shown()
        emit({ streamId, type: 'notice', notice: 'apps' })
      }

      let stopReason: string | null = null
      // A temporary chat neither reads memory nor offers to add to it.
      const memory = request.temporary ? false : this.memoryOn()
      const system = (files ? WORKSPACE_PROMPT : SYSTEM_PROMPT) + (memory ? memoryPrompt(this.store.memory()) : '') + (memory === 'suggest' ? REMEMBER_INSTRUCTIONS : '') + replyStylePrompt(projectStyle ?? this.replyStyle()) + (project ? `\n\n${project}` : '') + (request.messages.some((message) => message.role === 'user' && splitDocuments(message.content).documents.length > 0) ? `\n\n${DOCUMENTS_PROMPT}` : '')
      const firstParty = !!this.store.provider(chat.providerId)?.firstParty
      const convo: ChatMessage[] = [...withContext(request.messages, pages, request.selection)]
      const key = `${chat.providerId}\n${chat.model}`
      // scTerra AI's server says whether it takes tools and pictures; one that hasn't said gets neither.
      const hosted = !!this.store.provider(chat.providerId)?.hosted
      const features = hosted ? await unlessStopped(this.store.hostedFeaturesFresh()) : null
      const toolsHere = !hosted || !!features?.tools
      const sharedTab = request.includePage && request.tabId !== null && this.contentsFor(request.tabId) && !this.siteOff(this.contentsFor(request.tabId)!.getURL()) ? request.tabId : null
      const extra = this.chatTools && toolsHere ? await unlessStopped(this.chatTools.specs(sharedTab, hosted ? (features?.vision ?? null) : visionGuess(chat.model), folder)) : { specs: [], mcp: [], browser: false, apps: false, appsOpenOnly: false, folder: false }
      // Without tools, a folder handed over can't be worked in.
      if (folder && !extra.folder) emit({ streamId, type: 'step', text: `${folder.name} isn’t used: this model can’t work with files. Pick a model from your own key under the box.` })
      // Apps can't be used this time (turned off, scTerra AI, or no X display): the model is told why.
      const appsUnavailable = this.chatTools?.appsUnavailable()
      // Anything missing or unknown is the safest mode, whoever sent it.
      const permission = chatPermission(request.permission)
      // Plan only offers just the tools that read; the plan itself is one of them (1.1.6).
      const planOnly = permission === 'plan'
      const offered = planOnly ? extra.specs.filter((spec) => chatToolKind(spec.name, extra.mcp) === 'read') : extra.specs
      const allowed = new Set<string>()
      let wrote = false
      // Rounds of app steps alone don't count towards the rounds of tools, as a task in an app takes
      // many steps; they have their own, larger cap in app control, and Esc or Stop end them.
      let counted = 0
      // Where the rounds stop unless the person says to keep going (1.1.7).
      let limit = MAX_CHAT_TOOL_ROUNDS
      // Tools left off for this reply after a refusal, until it's known that going without them works.
      let toolsOff = false
      for (let round = 0; ; round++) {
        // The last round answers with what it has.
        const offerExtra = counted < limit && round < limit + MAX_APP_ACTIONS
        const uses: ToolUse[] = []
        let blocks: unknown[] | undefined
        let said = ''
        let asked = false
        // Goes at this round that failed in a way that may pass, and what the last of them had said
        // before it broke off, which stays until the next one has something to put in its place.
        let tried = 0
        let broken: { text: number; reasoning: number } | null = null
        const wroteBefore: boolean = wrote
        for (;;) {
          const withTool = toolsHere && !toolsOff && !this.noReportTool.has(key)
          const wanted = withTool ? [REPORT_TOOL, ASK_TOOL, ...(offerExtra ? offered : [])] : []
          const tools = hosted ? fitTools(wanted, features) : wanted
          const call = reportCallText()
          // Why apps aren't offered, while they could be asked for: off or unsupported here, or no tools for this model at all.
          const appsNote = !offerExtra || appsUnavailable === undefined ? null : appsUnavailable ?? (withTool ? null : hosted ? HOSTED_APPS_NOTE : NO_TOOLS_APPS_NOTE)
          const base = appsNote ? `${system}\n\n${appsAbsentPrompt(appsNote)}` : system
          let sent = false
          const shown = { text: 0, reasoning: 0 }
          const replaceBroken = () => {
            if (broken && (broken.text || broken.reasoning)) emit({ streamId, type: 'restart', dropText: broken.text, dropReasoning: broken.reasoning })
            broken = null
          }
          const put = (piece: string) => {
            shown.text += piece.length
            emit({ streamId, type: 'text', text: piece })
          }
          const text = (piece: string) => {
            if (!piece) return
            replaceBroken()
            // A new round's words start a new paragraph after the last one's.
            if (!sent && wrote && round > 0) put('\n\n')
            sent = true
            wrote = true
            said += piece
            put(piece)
          }
          try {
            const stream = provider.chat({
              model: chat.model,
              system: withTool ? `${base}\n\n${REPORT_TOOL_PROMPT}\n\n${ASK_TOOL_PROMPT}${tools.length > 2 ? `\n\n${chatToolsPrompt(permission, extra.browser, planOnly ? false : extra.appsOpenOnly ? 'open' : extra.apps, extra.folder ? folder : null)}` : ''}` : `${base}\n\n${QUESTION_INSTRUCTIONS}`,
              messages: convo,
              maxTokens: MAX_OUTPUT_TOKENS,
              signal: controller.signal,
              // A level picked under the box: the model thinks that hard, and its reasoning comes back to show.
              ...(request.effort ? { effort: request.effort, reasoning: true } : {}),
              ...(withTool ? { tools } : {})
            })
            for await (const event of stream) {
              if (event.type === 'text') text(event.text)
              if (event.type === 'reasoning' && event.text) {
                replaceBroken()
                shown.reasoning += event.text.length
                emit({ streamId, type: 'reasoning', text: event.text })
              }
              if (event.type === 'tool-delta' && event.name === REPORT_TOOL.name) text(call.delta(event.index, event.text))
              if (event.type === 'tool' && event.use.name === REPORT_TOOL.name) text(call.whole(event.use.input))
              // Questions end the reply as a block the page shows as buttons; the answer is the next message.
              if (event.type === 'tool' && event.use.name === ASK_TOOL.name && event.use.input) {
                asked = true
                text(`${call.end()}\n\n\`\`\`${QUESTION_FENCE}\n${JSON.stringify(event.use.input)}\n\`\`\``)
              }
              if (event.type === 'tool') uses.push(event.use)
              if (event.type === 'blocks') blocks = event.blocks
              if (event.type === 'usage') {
                this.store.addUsage(chat.providerId, chat.model, event.inputTokens, event.outputTokens)
                emit({ streamId, type: 'usage', inputTokens: event.inputTokens, outputTokens: event.outputTokens, cost: firstParty ? estimateCost(chat.model, event.inputTokens, event.outputTokens) : null })
              }
              if (event.type === 'stop') stopReason = event.reason
            }
            text(call.end())
            // Nothing at all, with no reason given, is a hiccup more often than an answer: that gets one more go.
            if (!wrote && uses.length === 0 && tried === 0 && !controller.signal.aborted && !FULL_STOPS.has(stopReason ?? '')) throw new AiError('server', EMPTY_REPLY)
            replaceBroken()
            // Going without tools worked where asking with them was refused: this model goes without for the session.
            if (toolsOff) this.noReportTool.add(key)
            break
          } catch (error) {
            const refused = withTool && !sent && !controller.signal.aborted && error instanceof AiError && error.kind === 'bad-request'
            // A picture of the person's the model can't take: it goes again without, and says so.
            const turnedDown = !sent && !controller.signal.aborted && error instanceof AiError && error.kind === 'bad-request'
            if (turnedDown && convo.some((message) => message.images?.length)) {
              for (const message of convo) if (message.images?.length) Object.assign(message, { images: undefined, content: `${message.content}\n\n(A picture was attached, but it couldn't be sent: this model may not take pictures. Say so if the question needs it.)` })
              continue
            }
            // A picture the model can't take: the round goes again with words in its place.
            const pictures = convo.at(-1)?.toolResults?.some((result) => result.images?.length)
            if (refused && pictures) {
              for (const result of convo.at(-1)!.toolResults!) if (result.images?.length) Object.assign(result, { images: undefined, output: `${result.output}\n(The picture couldn't be sent: this model may not take pictures.)` })
              continue
            }
            // A provider or model that doesn't take tools says so at once. The report is then written as text.
            // It's only remembered once the same request goes through without them: a 400 for a message too
            // long for the model would otherwise turn tools off for it until scTerra restarts.
            if (refused && round === 0) {
              toolsOff = true
              continue
            }
            // Busy, out of reach or broken off part-way: asked again after a moment, as Terra Code does (1.2.2).
            // No tool has run yet, as those wait for the whole reply, so nothing happens twice.
            const seconds = controller.signal.aborted ? null : retryIn(error, tried++)
            if (seconds === null) throw error
            const why = retryReason(error, this.providerName(chat))
            emit({ streamId, type: 'retrying', why, seconds })
            await pause(seconds, controller.signal)
            if (controller.signal.aborted) throw error
            emit({ streamId, type: 'retrying', why, seconds: 0 })
            // One that broke off before saying anything leaves what the one before it said.
            if (shown.text || shown.reasoning) broken = shown
            uses.length = 0
            blocks = undefined
            said = ''
            asked = false
            wrote = wroteBefore
          }
        }
        const work = uses.filter((use) => use.name !== REPORT_TOOL.name && use.name !== ASK_TOOL.name)
        if (asked || !this.chatTools || controller.signal.aborted) break
        // Every round of tools is used up. Calls made anyway don't run, and a reply with nothing more to say isn't left blank.
        if (!offerExtra && (work.length > 0 || !said.trim())) {
          // Stopped by the cap that counts app steps too, it says how many rounds that was, not the tools' limit.
          emit({ streamId, type: 'text', text: `${wrote ? '\n\n' : ''}${roundLimitNote(counted < limit ? round : limit)}` })
          break
        }
        if (work.length === 0) break
        convo.push({ role: 'assistant', content: said, toolUses: uses, ...(blocks ? { blocks } : {}) })
        const toolContext: ChatToolContext = { streamId, tabId: sharedTab, emit, signal: controller.signal, permission, chatTabId: chatTab, folder: extra.folder ? folder : null, appsOpenOnly: extra.appsOpenOnly, stop: () => controller.abort() }
        const ran = await this.chatTools.runAll(work, extra.mcp, toolContext, allowed)
        if (controller.signal.aborted) break
        const results: ToolOutput[] = uses.map((use) => (use.name === REPORT_TOOL.name || use.name === ASK_TOOL.name ? { id: use.id, tool: use.name, output: 'Shown to the person.' } : ran.shift()!))
        if (!work.every((use) => APP_TOOL_NAMES.has(use.name))) counted++
        // At the limit a long job asks whether to keep going, as Claude does; Full auto keeps going by itself, up to the most ever.
        if (counted === limit && limit < MAX_CHAT_TOOL_ROUNDS_EVER && !planOnly) {
          const more = permission === 'full' || (await this.chatTools.ask(toolContext, KEEP_GOING.text(counted), KEEP_GOING.reason))
          if (controller.signal.aborted) break
          if (more) limit += MAX_CHAT_TOOL_ROUNDS
        }
        const last = counted === limit || round === limit + MAX_APP_ACTIONS - 1
        convo.push({ role: 'user', content: last ? LAST_ROUND_NOTE : '', toolResults: results })
        keepNewestPictures(convo)
      }
      // Ending on the tool call is an ordinary ending here, as the report is the reply.
      emit({ streamId, type: 'done', stopReason: controller.signal.aborted ? 'cancelled' : stopReason === 'tool_use' || stopReason === 'tool_calls' ? null : stopReason })
    } catch (error) {
      if (controller.signal.aborted) emit({ streamId, type: 'done', stopReason: 'cancelled' })
      else emit({ streamId, type: 'error', ...errorDetails(error) })
    } finally {
      this.running.delete(streamId)
      this.chatTools?.endReply(streamId)
    }
  }

  private async readPages(request: AssistantRequest, streamId: string, emit: (event: AssistantEvent) => void): Promise<PageContext[]> {
    const ids = [...new Set([...(request.includePage && request.tabId !== null ? [request.tabId] : []), ...request.extraTabIds])]
    const allowed = ids.slice(0, MAX_MENTIONED_TABS + 1).flatMap((id) => {
      const contents = this.contentsFor(id)
      if (!contents || !URL.canParse(contents.getURL())) return []
      return this.store.disabledHosts().includes(new URL(effectiveUrl(contents.getURL())).host) ? [] : [contents]
    })
    // Only the person's own words go to the search engine: never the text of a document sent with them, or
    // the instructions behind a report. Asked to carry on, it's what they asked before that.
    const asked = request.messages.findLast((message) => message.role === 'user' && message.content !== CONTINUE_PROMPT && message.content !== REPAIR_PROMPT)
    const question = request.webSearch && asked ? shownMessage(asked.content) : ''
    const isSiteOff = (url: string) => URL.canParse(url) && this.store.disabledHosts().includes(new URL(url).host)
    const [read, web] = await Promise.all([
      Promise.all(allowed.map(async (contents) => ({ page: await extractContext(contents), tabId: this.tabIdOf(contents) }))),
      // A failed search shouldn't stop the question being answered from what else there is.
      question ? webContext(question, isSiteOff).catch(() => []) : Promise.resolve([])
    ])
    const found = [
      ...read.filter((entry): entry is { page: NonNullable<typeof entry.page>; tabId: number | null } => entry.page !== null),
      ...web.map((page) => ({ page: { ...page, source: 'page' as const }, tabId: null }))
    ]
    if (found.length === 0) return []

    const limit = Math.floor(MAX_PAGE_CHARS / found.length)
    // Numbered in the order sent, which is how the model is told to cite them.
    const trimmed = found.map(({ page }, index) => ({ ...page, ...trimPage(page.text, limit), id: index + 1 }))
    emit({
      streamId,
      type: 'context',
      // Kept with the chat, which wouldn't save with a title past what it takes.
      title: trimmed.map((page) => page.title).join(', ').slice(0, 2000),
      truncated: trimmed.some((page) => page.truncated),
      source: trimmed.length === 1 ? trimmed[0]!.source : 'page',
      sources: trimmed.map((page, index) => ({ n: page.id, tabId: found[index]!.tabId, title: page.title, url: page.url, kind: page.source }))
    })
    return trimmed
  }
}

/** What Terra Code needs from the window it lives in. */
export interface CoderHome {
  dir: string
  keep: () => boolean
  trust?: CoderTrust
  sandbox?: () => SandboxMode
  autoCompact?: () => boolean
  autoCheck?: () => boolean
  autoFormat?: () => boolean
  showReasoning?: () => boolean
  /** Which model helpers use: the session's, or the quick model. */
  agentModel?: () => 'session' | 'quick'
  mcp?: CoderMcpHost
  browser?: CoderBrowserHost
  github?: CoderGithubHost
  budget?: () => number
  style?: () => CoderStyle
  lspProblems?: () => boolean
  /** Terra Code's chosen folder, for project MCP servers the chat may use too. */
  folder?: () => string
  /** A desktop notification, for what Terra Code's Notification hooks print. */
  notify?: (text: string) => void
  /** Folders a project may also read and edit, from /add-dir. */
  extraDirs?: (folder: string) => string[]
  /** The project a session's separate copy was made from, whose deny rules hold in the copy too. */
  worktreeProject?: (folder: string) => string | null
  /** Agent mode shows its plan before acting. */
  agentPlanFirst?: () => boolean
  /** Browsing history for the chat's search_history tool (titles and addresses only). */
  history?: (words: string[], days: number) => { title: string; url: string; lastVisit: number; visitCount: number }[]
  historyAllowed?: () => boolean
  /** The window's tabs, bookmarks and reading list, for the chat's browser tools. */
  chatBrowser?: ChatBrowserHost
  /** Desktop apps for the chat, when the person turns them on. */
  apps?: ChatToolHost['apps']
  /** Whether this message should carry the one-time notice that the assistant may use apps, and marking it shown. */
  appsNotice?: { due: () => boolean; shown: () => void }
  /** Folders handed to a chat (Cowork). */
  cowork?: ChatToolHost['cowork']
}
