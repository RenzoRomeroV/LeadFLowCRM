import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Every screen that shows a customer uses the illustrated ContactAvatar
// instead of a bare initial.
const root = join(__dirname, '..', '..', '..')
const SCREENS = [
  'src/components/inbox/conversation-list.tsx',
  'src/components/inbox/message-thread.tsx',
  'src/components/inbox/contact-sidebar.tsx',
  'src/components/contacts/contact-detail-view.tsx',
  'src/components/pipelines/deal-card.tsx',
  'src/components/dashboard/reply-queue-card.tsx',
]

describe('contact avatars across the app', () => {
  it.each(SCREENS)('%s renders <ContactAvatar>', (file) => {
    const src = readFileSync(join(root, file), 'utf8')
    expect(src).toMatch(/<ContactAvatar\b/)
  })
})
