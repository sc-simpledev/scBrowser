/** Shown under a reply that hit its length limit, with an offer to carry on. */
export const CUT_OFF = 'The reply hit its length limit.'

/** Why a reply ended early, in words, by the reason its provider gave. Shared by the sidebar and the Assistant page. */
export const STOP_NOTES: Record<string, string> = {
  max_tokens: CUT_OFF,
  length: CUT_OFF,
  refusal: 'The model declined to answer this.',
  content_filter: 'The provider filtered this reply.',
  cancelled: 'Stopped.'
}

/** Said when a chat couldn't be kept, so it doesn't quietly stop saving. */
export const CHAT_NOT_SAVED = 'This chat couldn’t be saved. Save it as Markdown to keep a copy.'

/** Said when main turns a message down before any reply starts, so the chat isn't left waiting (1.1.8). */
export const SEND_FAILED = 'The message couldn’t be sent. Try again.'
