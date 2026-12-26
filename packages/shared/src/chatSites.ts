/** Other assistants that can take the side panel's place: their own sites, signed in to with the person's own account. */
export const CHAT_SITES = [
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', host: 'claude.ai' },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', host: 'chatgpt.com' }
] as const

export type ChatSiteId = (typeof CHAT_SITES)[number]['id']

export const chatSite = (id: unknown) => CHAT_SITES.find((site) => site.id === id) ?? null
export const isChatSiteId = (value: unknown): value is ChatSiteId => chatSite(value) !== null
