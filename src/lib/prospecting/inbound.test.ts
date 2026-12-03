import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb, type Respond } from './__fixtures__/fake-db'

const h = vi.hoisted(() => ({ sendMessageToConversation: vi.fn(), optOutProspect: vi.fn() }))
vi.mock('@/lib/whatsapp/send-message', () => ({ sendMessageToConversation: h.sendMessageToConversation }))
vi.mock('./opt-out', () => ({ optOutProspect: h.optOutProspect }))

import { COURTESY_REPLY, handleProspectInbound } from './inbound'

let prospect: Record<string, unknown> | null
let respond: Respond
let fake: ReturnType<typeof fakeDb>

beforeEach(() => {
  vi.clearAllMocks()
  prospect = { id: 'p1', status: 'sent', phone_normalized: '51973032107', contact_id: 'contact-1' }
  respond = (c) => {
    if (c.table === 'prospects' && c.op === 'select') return { data: prospect }
    if (c.table === 'prospects' && c.op === 'update') return { data: [{ id: 'p1' }] }
    return undefined
  }
  fake = fakeDb((c) => respond(c))
  h.sendMessageToConversation.mockResolvedValue({ messageId: 'm', whatsappMessageId: 'w' })
})

const handle = (interactiveReplyId: string | null, text = '') =>
  handleProspectInbound(fake.db as never, {
    accountId: 'acc-1',
    contactId: 'contact-1',
    conversationId: 'conv-1',
    interactiveReplyId,
    text,
    configOwnerUserId: 'owner-1',
  })

describe('handleProspectInbound', () => {
  it('"No, gracias" excludes the business forever, answers politely, and keeps it out of the pipeline and the bot', async () => {
    expect(await handle('PROSPECT_NO:p1', 'No, gracias')).toEqual({ skipDeal: true, skipAi: true, forceAi: false })
    expect(fake.find('prospects', 'update')[0]!.payload).toMatchObject({ status: 'not_interested' })
    expect(h.optOutProspect).toHaveBeenCalledWith(
      fake.db,
      expect.objectContaining({ accountId: 'acc-1', phoneNormalized: '51973032107', contactId: 'contact-1', reason: 'button' }),
    )
    expect(h.sendMessageToConversation).toHaveBeenCalledWith(fake.db, 'acc-1', {
      conversationId: 'conv-1',
      messageType: 'text',
      contentText: COURTESY_REPLY,
    })
    expect(COURTESY_REPLY).toBe('Entendido, gracias por su tiempo. No volveremos a escribirle.')
  })

  it('a second "No" tap is quiet (no second courtesy message)', async () => {
    prospect = { ...prospect!, status: 'not_interested' }
    expect(await handle('PROSPECT_NO:p1')).toEqual({ skipDeal: true, skipAi: true, forceAi: false })
    expect(h.sendMessageToConversation).not.toHaveBeenCalled()
    expect(h.optOutProspect).not.toHaveBeenCalled()
  })

  it('"Sí" marks interest and wakes the chatbot', async () => {
    expect(await handle('PROSPECT_YES:p1', 'Sí, quiero ver')).toEqual({ skipDeal: false, skipAi: false, forceAi: true })
    expect(fake.find('prospects', 'update')[0]!.payload).toMatchObject({ status: 'interested' })
  })

  it('a typed "no me interesa" from a contacted prospect counts as a no', async () => {
    expect(await handle(null, 'no me interesa, gracias')).toEqual({ skipDeal: true, skipAi: true, forceAi: false })
    expect(h.optOutProspect).toHaveBeenCalledWith(fake.db, expect.objectContaining({ reason: 'text' }))
  })

  it('any other reply marks the prospect as replied and lets the bot answer normally', async () => {
    expect(await handle(null, 'Hola, ¿cuánto cuesta?')).toEqual({ skipDeal: false, skipAi: false, forceAi: false })
    expect(fake.find('prospects', 'update')[0]!.payload).toMatchObject({ status: 'replied' })
  })

  // Final review: once declined, a typed "no" again must not open a deal
  // nor wake the bot for someone who asked us to stop.
  it('a typed "no" from an already-declined prospect stays silent', async () => {
    prospect = { ...prospect!, status: 'not_interested' }
    expect(await handle(null, 'ya les dije que no me interesa')).toEqual({ skipDeal: true, skipAi: true, forceAi: false })
    expect(h.sendMessageToConversation).not.toHaveBeenCalled()
    expect(h.optOutProspect).not.toHaveBeenCalled()
    // Anything else from them is a normal conversation again.
    expect(await handle(null, 'Hola, ahora sí me interesa')).toEqual({ skipDeal: false, skipAi: false, forceAi: false })
  })

  // Two "no" messages processed at the same time: only the one whose
  // update actually changed the row says goodbye.
  it('sends the goodbye only when this message actually declined the prospect', async () => {
    respond = (c) => {
      if (c.table === 'prospects' && c.op === 'select') return { data: prospect }
      if (c.table === 'prospects' && c.op === 'update') return { data: [] } // a concurrent message won
      return undefined
    }
    expect(await handle('PROSPECT_NO:p1')).toEqual({ skipDeal: true, skipAi: true, forceAi: false })
    const update = fake.find('prospects', 'update')[0]!
    expect(update.filters).toContainEqual(['not', 'status', 'in'])
    expect(h.sendMessageToConversation).not.toHaveBeenCalled()
    expect(h.optOutProspect).not.toHaveBeenCalled()
  })

  it('ignores contacts that are not prospects, and never throws', async () => {
    prospect = null
    expect(await handle(null, 'no me interesa')).toEqual({ skipDeal: false, skipAi: false, forceAi: false })
    const broken = { from: () => { throw new Error('boom') } }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(
      await handleProspectInbound(broken as never, {
        accountId: 'a', contactId: 'c', conversationId: 'v', interactiveReplyId: 'PROSPECT_NO:p1', text: '', configOwnerUserId: 'o',
      }),
    ).toEqual({ skipDeal: false, skipAi: false, forceAi: false })
    spy.mockRestore()
  })
})
