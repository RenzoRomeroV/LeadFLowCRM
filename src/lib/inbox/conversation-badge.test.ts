import { describe, expect, it } from 'vitest'
import { conversationBadge } from './conversation-badge'

// WhatsApp-style list: a green counter of unread messages that disappears
// once the conversation is opened (unread_count is reset to 0 then). The old
// green "open" dot on every row said nothing, so it is gone; pending/closed
// still get their small coloured dot.
describe('conversationBadge', () => {
  it('shows the unread counter when there are unread messages', () => {
    expect(conversationBadge({ unread_count: 3, status: 'open' })).toEqual({ kind: 'unread', count: 3 })
    expect(conversationBadge({ unread_count: 1, status: 'closed' })).toEqual({ kind: 'unread', count: 1 })
  })

  it('keeps the real count (the row renders 99+ for big numbers)', () => {
    expect(conversationBadge({ unread_count: 150, status: 'open' })).toEqual({ kind: 'unread', count: 150 })
  })

  it('shows nothing for a read, open conversation', () => {
    expect(conversationBadge({ unread_count: 0, status: 'open' })).toBeNull()
  })

  it('keeps a status dot for pending and closed conversations', () => {
    expect(conversationBadge({ unread_count: 0, status: 'pending' })).toEqual({ kind: 'status', status: 'pending' })
    expect(conversationBadge({ unread_count: 0, status: 'closed' })).toEqual({ kind: 'status', status: 'closed' })
  })
})
