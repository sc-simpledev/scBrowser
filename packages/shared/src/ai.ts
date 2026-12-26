import type { CitationSource } from './citations'
import type { CoderEffort } from './coder'
import type { CoworkOutputs } from './cowork'
export type ProviderProtocol = 'anthropic' | 'openai'

/** A configured AI provider. Secrets live separately and never leave the main process. */
export interface ProviderConfig {
  id: string
  name: string
  protocol: ProviderProtocol
  baseUrl: string
  /** Models typed in by hand, for endpoints that can't list them. */
  models: string[]
  /** Set on Anthropic's own API, where its first-party-only request options are safe. */
  firstParty: boolean
  /** Our own service, which needs no key and has shared free limits. */
  hosted?: boolean
}

export interface ProviderPreset {
  id: string
  name: string
  protocol: ProviderProtocol
  baseUrl: string
  needsKey: boolean
  firstParty?: boolean
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: 'anthropic', name: 'Anthropic', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', needsKey: true, firstParty: true },
  { id: 'openai', name: 'OpenAI', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true },
  { id: 'gemini', name: 'Google Gemini', protocol: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true },
  { id: 'openrouter', name: 'OpenRouter', protocol: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true },
  { id: 'ollama', name: 'Ollama (local)', protocol: 'openai', baseUrl: 'http://localhost:11434/v1', needsKey: false },
  { id: 'lmstudio', name: 'LM Studio (local)', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', needsKey: false }
]

/** Address of the hosted AI service. SCTERRA_AI_URL overrides it, and `off` hides it. */
export const HOSTED_AI_URL = 'https://scterra-ai.scspace-dev.workers.dev/v1'
export const HOSTED_PROVIDER_ID = 'scterra'
export const HOSTED_MODEL = 'scterra-chat'
export const HOSTED_NAME = 'scTerra AI'

/** A saved prompt, run from the assistant by typing `/`. */
export interface Skill {
  id: string
  name: string
  prompt: string
}

/** Ready-made skills to add with one click on sc://ai, like Dia's skills gallery. */
export const SKILL_GALLERY: { name: string; description: string; prompt: string }[] = [
  { name: 'Key points', description: 'The page in short bullets', prompt: 'List the key points of this page as short bullets, most important first.' },
  { name: 'Find the catch', description: 'Fees, limits and fine print', prompt: 'Read this page as a careful lawyer would. What are the catches someone could miss: fees, limits, renewals, cancellation terms or uses of their data? Quote the lines they come from.' },
  { name: 'Counterarguments', description: 'The best case against it', prompt: 'What are the strongest arguments against what this page claims? Say which are well supported and which are weak.' },
  { name: 'Action items', description: 'Tasks, owners and dates', prompt: 'List every action item in this page or selection as a checklist, with who owns it and any deadline. Say if none are given.' },
  { name: 'Explain like I’m new', description: 'Plain words and an example', prompt: 'Explain this to someone new to the subject: plain words, no jargon, and one everyday example.' },
  { name: 'Draft a reply', description: 'A short reply in my voice', prompt: 'Draft a short, friendly reply to this message or email. Match its tone, keep it brief, and put anything you don’t know in [brackets] for me to fill in.' },
  { name: 'Quiz me', description: 'Five questions to check myself', prompt: 'Write five quick questions to test what I learned from this page, mixing recall and understanding. Put the answers at the end.' },
  { name: 'Sum up the reviews', description: 'What people say, on balance', prompt: 'Summarise what the reviews or comments on this page say: the main opinions, roughly how many share each, and any standout points or warnings.' }
]

export const DEFAULT_SKILLS: Skill[] = [
  { id: 'simple', name: 'Explain simply', prompt: 'Explain this page in plain language, as if to someone new to the topic.' },
  { id: 'points', name: 'Key points', prompt: 'List the key points of this page as short bullets.' },
  { id: 'questions', name: 'What should I ask?', prompt: 'What are the most useful questions to ask about this page?' }
]

/** Which model does which job. */
export type ModelRole = 'chat' | 'fast'

export interface ModelRef {
  providerId: string
  model: string
}

export interface ProviderUsage {
  inputTokens: number
  outputTokens: number
  /** Estimated spend in US dollars; null when any usage came from a model with no known price. */
  estimatedUsd: number | null
}

/** Published US dollar prices per million tokens, for Anthropic's own API. */
const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  'claude-fable-5-1': { input: 10, output: 50 },
  'claude-fable-5': { input: 10, output: 50 },
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-opus-4-8': { input: 5, output: 25 },
  'claude-opus-4-7': { input: 5, output: 25 },
  'claude-opus-4-6': { input: 5, output: 25 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-haiku-4-5': { input: 1, output: 5 }
}

/** Claude Haiku 5.5 charges more once a prompt passes this size. */
const HAIKU_LONG_PROMPT_TOKENS = 100_000
const HAIKU_LONG_PROMPT_PRICE = { input: 0.5, output: 2.5 }

export function estimateCost(model: string, inputTokens: number, outputTokens: number): number | null {
  const base = MODEL_PRICES[model]
  if (!base) return null
  const price = model === 'claude-haiku-5-5' && inputTokens > HAIKU_LONG_PROMPT_TOKENS ? HAIKU_LONG_PROMPT_PRICE : base
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000
}

/** What the settings page sees; holds no secrets. */
export interface AiState {
  providers: (ProviderConfig & { hasKey: boolean })[]
  roles: Partial<Record<ModelRole, ModelRef>>
  usage: Record<string, ProviderUsage>
  disabledHosts: string[]
  /** False when the OS has no keyring, so keys are only obfuscated on disk. */
  keysProtected: boolean
  /** Whether this build has a hosted service to offer. */
  hostedAvailable: boolean
  skills: Skill[]
}

export interface AiStatus {
  ready: boolean
  model: string | null
  providerName: string | null
  /** Sites whose pages are never sent to AI. */
  disabledHosts: string[]
  hostedAvailable: boolean
  skills: Skill[]
  /** Whether the chat model takes pictures, guessed from its name; null when it can't be told, and it's tried. */
  vision: boolean | null
}

export interface AssistantMessage {
  role: 'user' | 'assistant'
  content: string
  /** Pictures sent with a message of the person's, as data addresses. */
  images?: string[]
}

/** Pictures in one request, and the most one may weigh as a data address. */
export const MAX_CHAT_IMAGES = 6
export const MAX_CHAT_IMAGE_CHARS = 3_000_000
export const isChatImage = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_CHAT_IMAGE_CHARS && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)

/**
 * Photos go with every message of a chat, so a follow-up can still see them, but only the newest
 * `max` in all fit a request. Older ones are left off, newest message first.
 */
export function newestPictures<T extends { images?: string[] }>(messages: readonly T[], max = MAX_CHAT_IMAGES): T[] {
  let room = max
  return messages
    .slice()
    .reverse()
    .map((message) => {
      if (!message.images?.length) return message
      const kept = room > 0 ? message.images.slice(-room) : []
      room -= kept.length
      const { images: _images, ...rest } = message
      return (kept.length ? { ...rest, images: kept } : rest) as T
    })
    .reverse()
}

/** Families known to read only text. Others that aren't known either way are tried, and say so if they can't. */
const TEXT_ONLY = /^(?:.*\/)?(?:gpt-3\.5|o1-mini|o3-mini|claude-(?:2|instant)|codestral|mixtral|mistral-7b|deepseek-(?:chat|coder|reasoner|r1|v[23])|llama-?2|llama-?3(?:\.1)?(?:[:-]|$)|qwen(?:2(?:\.5)?)?(?:-coder)?[:-](?!.*vl)|phi-?[23](?![^]*vision)|gemma-?2)/i
const TAKES_PICTURES = /claude-(?:3|opus|sonnet|haiku|fable)|gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4-vision|gpt-5|(?:^|\/)o[134](?!-mini)\b|gemini|grok-(?:4|.*vision)|vision|[-_.]vl\b|vl-|llava|pixtral|minicpm-v|moondream|gemma-?3|llama-?4|internvl|multimodal|mistral-(?:small|medium)-3/i

/** Whether a model takes pictures, from its name: true, false, or null when it can't be told. */
export function visionGuess(model: string | null | undefined): boolean | null {
  if (!model) return null
  if (TAKES_PICTURES.test(model)) return true
  if (TEXT_ONLY.test(model)) return false
  return null
}

export interface AssistantRequest {
  messages: AssistantMessage[]
  tabId: number | null
  /** Send the tab's readable text with this message. */
  includePage: boolean
  /** Other tabs @-mentioned in this message. */
  extraTabIds: number[]
  /** Text the person highlighted, quoted with their message. */
  selection: string | null
  /** Searches the web for the message first, and sends the top results' text with it. */
  webSearch?: boolean
  /** The project the chat is in: its instructions and files go with the message. */
  projectId?: string
  /** How much the assistant may do in the browser without asking. Missing means 'ask'. */
  permission?: ChatPermission
  /** How hard the model thinks, picked under the box. Set, its reasoning comes back to show; missing is the model's quick default. */
  effort?: CoderEffort
  /** The page shows one-time notices above the reply (the assistant page and the side panel, not the address bar's answer). */
  notices?: boolean
  /** The folder handed to this chat, by the id it was granted under. Only sc://assistant's counts. */
  folderId?: string
  /** A temporary chat: memory is neither used nor offered, and the page keeps nothing. */
  temporary?: boolean
  /** This reply only, on a model other than the chat one: Retry with another model (1.1.7). Must be a provider that's set up. */
  model?: ModelRef
}

/** How much the assistant may do in the browser without asking, picked under its box as in Claude. */
export type ChatPermission = 'plan' | 'ask' | 'edits' | 'auto' | 'full'

export const CHAT_PERMISSIONS: { id: ChatPermission; label: string; hint: string }[] = [
  { id: 'plan', label: 'Plan only', hint: 'Reads, looks and makes a plan, but changes nothing: no tabs, files, apps or page actions.' },
  { id: 'ask', label: 'Ask first', hint: 'Asks before anything that changes something.' },
  { id: 'edits', label: 'Auto-edit', hint: 'Opens, arranges and saves things on its own. Asks before anything that sends, submits, buys, deletes or closes.' },
  { id: 'auto', label: 'Auto', hint: 'Does everything on its own, except passwords, payments, buying and sending things to other people, which always ask.' },
  { id: 'full', label: 'Full auto', hint: 'Opens any app, sends, buys and deletes on its own. Asks only about passwords, cards and admin. Only for a task you watch.' }
]

/**
 * What the person reads, and must agree to, before Full auto is on (1.1.7). Kept plain and
 * complete: with it on nothing waits for a yes, so this is the only question they get.
 */
export const FULL_AUTO_WARNING = {
  title: 'Turn on Full auto?',
  points: [
    'The assistant stops asking first, with the few exceptions below. It opens any app, risky ones such as terminals and file managers included, and works in them, without a question.',
    'It can send messages and email, post, buy, pay, delete files and close tabs on its own, as you.',
    'A web page, file or app it reads can carry hidden instructions. With nothing asking first, one could make it do something you didn’t want.',
    'Mistakes happen fast and some can’t be undone: money spent, messages sent, files changed outside the bin.'
  ],
  still: 'It still asks before anything with a password, code or card number, in password managers, and before admin commands such as sudo. It never touches admin and password prompts in apps, password and card fields on web pages, or scTerra’s own windows.',
  advice: 'Use it only for a task you are watching. Stop under the box ends it, and Esc does while you’re in the chat or it’s in an app.',
  agree: 'I understand. Turn on Full auto'
}

export const isChatPermission = (value: unknown): value is ChatPermission => CHAT_PERMISSIONS.some((choice) => choice.id === value)

/** A permission as it was sent, with anything unknown read as the safest. */
export const chatPermission = (value: unknown): ChatPermission => (isChatPermission(value) ? value : 'ask')

/**
 * What a chat tool does, for deciding whether it asks: `read` only looks; `arrange` opens, moves
 * or saves things in the browser; `change` closes, deletes, sends, submits or acts on a page.
 */
export type ChatToolKind = 'read' | 'arrange' | 'change'

/**
 * Passwords and payment details, buying, and sending something to another person. Agent mode
 * marks these "(asks you)" in its plan and never fills private fields, so the chat asks before
 * them in every mode too. Matched loosely on purpose: a needless question costs a click.
 */
const ALWAYS_ASK = [
  /\b(pass ?words?|pass ?codes?|pass ?phrases?|pin (codes?|numbers?)|one time (pass ?)?codes?|otp|2fa|two factor|verification codes?|log ?ins?|logging in|sign ?ins?|signing in|credentials?|api keys?|secret keys?|ssn|social security)\b/,
  /\b(card (numbers?|details)|credit cards?|debit cards?|cvv|cvc|security codes?|iban|bank (details|accounts?)|payments?|pay|paying|paid|checkout|billing)\b/,
  /\b(buy|buying|bought|purchases?|purchasing|purchased|(?<!in )orders?|ordering|ordered|subscribe|subscribing|book(ing)? (a|an|the|my|our|this|that|\d)|reserve|reservations?)\b/,
  /\b(send|sending|sent|e ?mails?|emailing|messages?|messaging|dms?|reply|replying|replies|post(ing)? (a|an|it|this|that|my|our|to|on|in)|publish|publishing|tweets?|comments?|commenting|submit|submitting|invites?|inviting)\b/
]

/**
 * Passwords, codes and card or bank numbers: the part of the always-ask list that asks in Full auto
 * too (1.1.7). Sending, buying and signing in with a saved session don't.
 */
const PRIVATE_DATA = [
  /\b(pass ?words?|pass ?codes?|pass ?phrases?|pin (codes?|numbers?)|one time (pass ?)?codes?|otp|2fa|two factor|verification codes?|credentials?|api keys?|secret keys?|ssn|social security)\b/,
  /\b(card (numbers?|details)|credit cards?|debit cards?|cvv|cvc|security codes?|iban|bank (details|accounts?))\b/
]

// Tool names and arguments come as send_email or sendEmail, which plain word matching would miss.
const toolWords = (detail: string) =>
  detail
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-./:@"{}[\],]+/g, ' ')
    .toLowerCase()

/** Whether what a tool would do touches the always-ask list, whatever the mode but Full auto. */
export function alwaysAsks(detail: string): boolean {
  const words = toolWords(detail)
  return ALWAYS_ASK.some((pattern) => pattern.test(words))
}

/** Whether what a tool would do touches passwords, codes or card numbers: asked about in every mode (1.1.7). */
export function privateData(detail: string): boolean {
  const words = toolWords(detail)
  return PRIVATE_DATA.some((pattern) => pattern.test(words))
}

/**
 * The one rule for whether a chat tool asks first. Reading never asks. Anything on the always-ask
 * list asks in every mode but Full auto, which asks only about private data (`privateData`). Otherwise arranging asks only in Ask first, and changes ask unless the
 * mode is Auto. `detail` is what the tool would do, in words: a task, or a tool's name and input.
 */
export function needsApproval(kind: ChatToolKind, permission: ChatPermission, detail = ''): boolean {
  if (kind === 'read') return false
  // Plan only changes nothing; a change that gets this far at least asks.
  if (permission === 'plan') return true
  // Full auto asks only about passwords, codes and card numbers: the rest the person agreed to,
  // with its warning, when they picked it.
  if (permission === 'full') return privateData(detail)
  if (alwaysAsks(detail)) return true
  return kind === 'arrange' ? permission === 'ask' : permission !== 'auto'
}

/** What a tool that changes something hears under Plan only (1.1.6). */
export const PLAN_ONLY_NOTE = 'Not run: the person chose Plan only, so nothing in the browser, the folder or an app is changed. Say what you would do, as a plan, and they can switch to another mode under the box to let it happen.'

/** Shared with the one page budget, so more tabs means less of each. */
export const MAX_MENTIONED_TABS = 8

/** Where the text sent with a message came from. */
export type ContextSource = 'page' | 'transcript' | 'pdf'

export type AssistantEvent =
  | { streamId: string; type: 'context'; title: string; truncated: boolean; source: ContextSource; sources?: CitationSource[] }
  | { streamId: string; type: 'text'; text: string }
  | { streamId: string; type: 'done'; stopReason: string | null }
  /** Agent mode: something it did, or wants permission to do. */
  | { streamId: string; type: 'step'; text: string }
  | { streamId: string; type: 'approval'; approvalId: string; text: string; reason: string; /** A third answer, in these words, that stands from now on. */ always?: string }
  /** `network`: the AI service couldn't be reached at all, which a VPN may get around. */
  | { streamId: string; type: 'error'; message: string; network?: boolean }
  /** The model couldn't answer just now, which may pass: why, and the seconds until it's asked again (0 as it is). */
  | { streamId: string; type: 'retrying'; why: string; seconds: number }
  /** A reply that broke off part-way has begun again: this many characters at the end of what's there give way to it. */
  | { streamId: string; type: 'restart'; dropText: number; dropReasoning: number }
  /** Tokens one request of this reply used, and its cost where the price is known, for the status line. */
  | { streamId: string; type: 'usage'; inputTokens: number; outputTokens: number; cost: number | null }
  /** The plan a Cowork reply keeps with its update_plan tool, shown as a checklist that ticks off. */
  | { streamId: string; type: 'plan'; steps: PlanStep[] }
  /** What the reply has made, changed, moved or deleted in the folder so far: the newest list replaces the last. */
  | { streamId: string; type: 'outputs'; outputs: CoworkOutputs }
  /** A piece of the model's reasoning, while a thinking level is picked, shown folded above the reply. */
  | { streamId: string; type: 'reasoning'; text: string }
  /** Something the person should know once, shown above the reply: that the assistant may use apps (on by default). */
  | { streamId: string; type: 'notice'; notice: 'apps' }

export interface RetryNotice {
  why: string
  seconds: number
}

export const retryText = ({ why, seconds }: RetryNotice) => (seconds > 0 ? `${why}. Trying again in ${Math.ceil(seconds)} s` : `${why}. Trying again`)

/** Takes back the end of what a reply had said, when it starts again. */
export const takeBack = (text: string, count: number) => (count > 0 ? text.slice(0, Math.max(0, text.length - count)) : text)

/** One step of the plan a reply works through. */
export interface PlanStep {
  text: string
  done: boolean
}

export const MAX_PLAN_STEPS = 12
const MAX_PLAN_STEP_CHARS = 200

/**
 * A plan as a model sends it: a list of steps, each `{ text, done }` or plain text (not done yet).
 * Blank steps are dropped and long ones cut; null if nothing usable is left.
 */
export function planSteps(value: unknown): PlanStep[] | null {
  if (!Array.isArray(value)) return null
  const steps = value.slice(0, MAX_PLAN_STEPS).flatMap((step: unknown): PlanStep[] => {
    const raw = typeof step === 'string' ? { text: step, done: false } : step && typeof step === 'object' ? (step as Record<string, unknown>) : null
    const text = raw && typeof raw.text === 'string' ? raw.text.replace(/\s+/g, ' ').trim().slice(0, MAX_PLAN_STEP_CHARS) : ''
    return text ? [{ text, done: raw!.done === true }] : []
  })
  return steps.length ? steps : null
}

/** A saved plan, checked as strictly as it's written. */
export const isPlan = (value: unknown): value is PlanStep[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= MAX_PLAN_STEPS &&
  value.every((step: unknown) => !!step && typeof step === 'object' && typeof (step as PlanStep).text === 'string' && (step as PlanStep).text.length <= MAX_PLAN_STEP_CHARS && typeof (step as PlanStep).done === 'boolean')

export const TRANSLATE_LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Japanese', 'Korean', 'Chinese', 'Arabic', 'Hindi', 'Russian'] as const
export type TranslateLanguage = (typeof TRANSLATE_LANGUAGES)[number]

export const GOOGLE_LANGUAGES: Record<TranslateLanguage, string> = {
  English: 'en', Spanish: 'es', French: 'fr', German: 'de', Portuguese: 'pt', Italian: 'it', Japanese: 'ja', Korean: 'ko', Chinese: 'zh-CN', Arabic: 'ar', Hindi: 'hi', Russian: 'ru'
}

/** Google answers with `[text, language]` for each one sent, or a plain string. Anything else is no answer. */
export function parseGoogleTranslation(reply: unknown, count: number): string[] | null {
  if (!Array.isArray(reply) || reply.length !== count) return null
  const texts = reply.map((item: unknown) => (Array.isArray(item) ? item[0] : item))
  return texts.every((text): text is string => typeof text === 'string') ? texts : null
}

export interface SavedTurn extends AssistantMessage {
  pageTitle?: string
  source?: ContextSource
  truncated?: boolean
  /** The pages this reply was given, to link its citations to. */
  sources?: CitationSource[]
  /** The checklist a Cowork reply worked through, as it ended. */
  plan?: PlanStep[]
  /** The model's reasoning before this reply, when a thinking level was picked. */
  thinking?: string
  /** How many photos went with this message. The photos themselves aren't kept with the chat. */
  pictures?: number
  /** What this reply made, changed, moved or deleted in the chat's folder, for Open and Undo later. */
  outputs?: CoworkOutputs
  /** The model that wrote this reply, as the person picked it (1.1.6). Older chats have none. */
  model?: string
}

/** A model's name as kept with a reply. */
export const MAX_MODEL_NAME = 200

/** Saved reasoning is cut to this, so a long think doesn't swell the chat. */
export const MAX_SAVED_THINKING = 20_000

export interface ChatSummary {
  id: string
  title: string
  updatedAt: number
  /** A Terra Code session's project folder. */
  folder?: string
  pinned?: boolean
  archived?: boolean
  /** A name the person gave it, shown as its title in place of its first message. */
  name?: string
  /** The project it's in, by id. */
  project?: string
}

export interface SavedChat extends ChatSummary {
  turns: SavedTurn[]
}

/** Hands a prompt to the assistant panel, e.g. from a menu or the omnibox. */
export interface AssistantPrompt {
  text: string
  selection: string | null
  includePage: boolean
  /** A picture to ask about, like an image on the page, as a data address. */
  image?: string | null
}

/** What the assistant calls itself. */
export const ASSISTANT_NAME = 'scAI'

export const SUMMARISE_PROMPT = 'Summarise this page.'

/** For a video with a transcript, a summary that jumps to each moment. */
export const VIDEO_SUMMARY_PROMPT = 'Summarise this video in two sentences, then list its key moments in order, each starting with its time from the transcript, like [1:23], so I can jump to them.'

export const isVideoPage = (url: string) => URL.canParse(url) && /(^|\.)youtube\.com$/.test(new URL(url).hostname) && new URL(url).pathname === '/watch'

/** The summary prompt that fits the page: key moments for a video, a plain summary otherwise. */
export const summarisePromptFor = (url: string) => (isVideoPage(url) ? VIDEO_SUMMARY_PROMPT : SUMMARISE_PROMPT)

export const isHttpUrl = (url: string) => /^https?:\/\//i.test(url)

/** A key sent over plain HTTP is readable on the network unless it stays on this machine. */
export function isInsecureEndpoint(baseUrl: string): boolean {
  try {
    const { protocol, hostname } = new URL(baseUrl)
    return protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  } catch {
    return false
  }
}
