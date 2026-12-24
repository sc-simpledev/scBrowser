import type { ChatSummary, ReportThemeId } from '@scbrowser/shared'
import type { CoworkFiles } from './ai/coworkFiles'
import type { ChatsRepo } from './storage/chats'
import type { KeyValueRepo } from './storage/kv'

/**
 * What's kept beside a saved chat's messages: its name, star, archive and project, the designs picked
 * for its reports and its folder. The assistant page and the side panel show and delete the same
 * chats, so both go through here.
 */

/** Pinned and archived chats, by id. */
export const CHAT_FLAGS_KEY = 'chats:flags'
export type ChatFlags = Record<string, { pinned?: boolean; archived?: boolean; name?: string; project?: string }>
export const chatFlags = (kv: KeyValueRepo): ChatFlags => {
  const saved = kv.get(CHAT_FLAGS_KEY)
  return saved && typeof saved === 'object' ? (saved as ChatFlags) : {}
}

/** The saved chats, newest first, under the names the person gave them and with what they set on each. */
export function listedChats(chats: Pick<ChatsRepo, 'list'>, kv: KeyValueRepo): ChatSummary[] {
  const flags = chatFlags(kv)
  return chats.list().map((chat) => {
    const { name, ...rest } = flags[chat.id] ?? {}
    return { ...chat, ...rest, ...(name ? { name, title: name } : {}) }
  })
}

/** Designs picked per report, as `chat id → title → design`. Small, so it lives in one kv entry. */
export const DESIGNS_KEY = 'chats:designs'
const MAX_DESIGN_CHATS = 300
type Designs = Record<string, Record<string, ReportThemeId>>
const allDesigns = (kv: KeyValueRepo): Designs => {
  const saved = kv.get(DESIGNS_KEY)
  return saved && typeof saved === 'object' ? (saved as Designs) : {}
}
export const designsOf = (kv: KeyValueRepo, id: string) => allDesigns(kv)[id] ?? {}
export function setDesign(kv: KeyValueRepo, id: string, title: string, theme: ReportThemeId): void {
  const all = allDesigns(kv)
  // The chat moves to the end, so the oldest are the ones that drop off.
  const chat = { ...(all[id] ?? {}), [title]: theme }
  delete all[id]
  const entries = [...Object.entries(all), [id, Object.fromEntries(Object.entries(chat).slice(-50))] as const].slice(-MAX_DESIGN_CHATS)
  kv.set(DESIGNS_KEY, Object.fromEntries(entries))
}

/** Deletes a chat with everything kept beside it. Terra Code's own record of a session is forgotten apart. */
export function forgetChat(id: string, { chats, kv, cowork }: { chats: Pick<ChatsRepo, 'delete'>; kv: KeyValueRepo; cowork: Pick<CoworkFiles, 'rememberForChat'> | null }): void {
  const flags = chatFlags(kv)
  if (flags[id]) {
    delete flags[id]
    kv.set(CHAT_FLAGS_KEY, flags)
  }
  const designs = allDesigns(kv)
  if (id in designs) {
    delete designs[id]
    kv.set(DESIGNS_KEY, designs)
  }
  cowork?.rememberForChat(id, null)
  chats.delete(id)
}
