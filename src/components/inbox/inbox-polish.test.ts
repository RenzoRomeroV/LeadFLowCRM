import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('inbox polish', () => {
  it('the chat thread scrolls without a visible scrollbar', () => {
    const src = read('src/components/inbox/message-thread.tsx')
    expect(src).toMatch(/ref=\{scrollRef\} className="[^"]*overflow-y-auto[^"]*scrollbar-none/)
  })

  it('the interactive-message dialog has a visible border and a hidden scrollbar', () => {
    const src = read('src/components/inbox/message-composer.tsx')
    const start = src.indexOf('{/* Interactive-message builder dialog. */}')
    expect(start).toBeGreaterThan(-1)
    const block = src.slice(start, start + 600)
    expect(block).toMatch(/<DialogContent className="[^"]*\bborder\b[^"]*border-border/)
    expect(block).toMatch(/max-h-\[70vh\] overflow-y-auto scrollbar-none/)
  })

  it('the list preview and the chat bubble hide the raw "[Unsupported message type …]" text', () => {
    for (const f of ['src/components/inbox/conversation-list.tsx', 'src/components/inbox/message-bubble.tsx']) {
      expect(read(f), f).toMatch(/isUnsupportedMessageText\(/)
    }
    const es = JSON.parse(read('messages/es.json'))
    const en = JSON.parse(read('messages/en.json'))
    for (const m of [es, en]) {
      expect(m.Inbox.conversationList.unsupported).toBeTruthy()
      expect(m.Inbox.bubble.unsupported).toBeTruthy()
    }
  })

  it('the conversation list renders the WhatsApp-style unread badge', () => {
    const src = read('src/components/inbox/conversation-list.tsx')
    expect(src).toMatch(/conversationBadge\(/)
  })
})
