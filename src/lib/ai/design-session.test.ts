import { describe, expect, it } from 'vitest'
import { emptyBrief } from './ad-brief'
import { MAX_SESSION_MESSAGES, designSessionIsEmpty, sanitizeDesignSession } from './design-session'

describe('sanitizeDesignSession', () => {
  it('returns null for anything that is not a session', () => {
    expect(sanitizeDesignSession(null)).toBeNull()
    expect(sanitizeDesignSession('x')).toBeNull()
  })

  // What the wizard saves with the post and restores when editing it the
  // next day: the brief, the whole chat, and the attached images.
  it('round-trips a saved session', () => {
    const session = {
      brief: { ...emptyBrief(), title: 'Tu WhatsApp más seguro', scene: 'Oficina' },
      messages: [
        { role: 'user', content: 'Quiero un anuncio de LeadFlow' },
        { role: 'assistant', content: 'Propongo este título…' },
      ],
      references: [{ path: 'account-acct-1/refs/logo.png', role: 'logo' }],
    }
    expect(sanitizeDesignSession(JSON.parse(JSON.stringify(session)))).toEqual(session)
  })

  it('drops invalid turns and references and keeps only the last messages', () => {
    const messages = Array.from({ length: MAX_SESSION_MESSAGES + 5 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `m${i}`,
    }))
    const s = sanitizeDesignSession({
      brief: { title: 7 },
      messages: [{ role: 'system', content: 'x' }, { role: 'user', content: '' }, ...messages],
      references: [
        { path: '../x.png', role: 'logo' },
        { path: 'account-a/x.png', role: 'banana' },
        { path: 'account-a/y.png', role: 'style' },
      ],
    })!
    expect(s.brief).toEqual(emptyBrief())
    expect(s.messages).toHaveLength(MAX_SESSION_MESSAGES)
    expect(s.messages.at(-1)!.content).toBe(`m${MAX_SESSION_MESSAGES + 4}`)
    expect(s.references).toEqual([{ path: 'account-a/y.png', role: 'style' }])
  })
})

describe('designSessionIsEmpty', () => {
  it('is empty until there is a chat, a brief text or a reference', () => {
    expect(designSessionIsEmpty({ brief: emptyBrief(), messages: [], references: [] })).toBe(true)
    expect(
      designSessionIsEmpty({ brief: emptyBrief(), messages: [{ role: 'user', content: 'hola' }], references: [] }),
    ).toBe(false)
    expect(designSessionIsEmpty({ brief: { ...emptyBrief(), scene: 'x' }, messages: [], references: [] })).toBe(false)
  })
})
