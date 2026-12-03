import type { ConversationStatus } from '@/types'

export type ConversationBadge =
  | { kind: 'unread'; count: number }
  | { kind: 'status'; status: Exclude<ConversationStatus, 'open'> }
  | null

/**
 * What the conversation row shows on the right, WhatsApp-style: a green
 * counter of unread messages (gone once the conversation is opened, since
 * opening resets `unread_count`). A read, open conversation shows nothing —
 * the old green "open" dot was on every row and said nothing. Pending and
 * closed keep a small coloured dot.
 */
export function conversationBadge(conversation: {
  unread_count: number
  status: ConversationStatus
}): ConversationBadge {
  if (conversation.unread_count > 0) return { kind: 'unread', count: conversation.unread_count }
  if (conversation.status === 'open') return null
  return { kind: 'status', status: conversation.status }
}
