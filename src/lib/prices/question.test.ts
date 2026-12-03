import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeFakeDb } from './fake-db.test-utils'

const h = vi.hoisted(() => ({
  engineSendText: vi.fn(),
  resolvePriceApprovers: vi.fn(),
  resolveAuditUserId: vi.fn(),
}))
vi.mock('@/lib/api/v1/contacts', () => ({ resolveAuditUserId: h.resolveAuditUserId }))

vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.engineSendText }))
vi.mock('./config', () => ({ resolvePriceApprovers: h.resolvePriceApprovers }))

import { askPriceQuestion, answerPriceQuestion } from './question'

const SETTINGS = { conflict_action: 'ask_approver', approver_timeout_minutes: 10 } as never
const HOLD = 'Déjame confirmar el precio actualizado, te respondo en un momento 🙌'
const HAND = 'Un asesor te confirma el precio en breve 🙌'

function world(extra: Record<string, unknown[]> = {}) {
  return {
    price_conflicts: [
      {
        id: 'cf1',
        account_id: 'acc',
        product_name: 'Corte de cabello',
        product_price: 50,
        status: 'open',
        mentions: [
          { source: 'instructions', document_id: null, price: 60, excerpt: 'x' },
          { source: 'knowledge', document_id: 'd1', price: 50, excerpt: 'y' },
        ],
      },
    ],
    price_questions: [],
    conversations: [
      { id: 'conv', assigned_agent_id: null, ai_autoreply_disabled: false, last_inbound_at: new Date().toISOString() },
    ],
    contacts: [{ id: 'ct', name: 'Ana', phone: '51999' }],
    notifications: [],
    profiles: [
      { account_id: 'acc', user_id: 'boss', account_role: 'agent' },
      { account_id: 'acc', user_id: 'adm', account_role: 'admin' },
      { account_id: 'acc', user_id: 'rando', account_role: 'agent' },
      { account_id: 'acc', user_id: 'viewer', account_role: 'viewer' },
    ],
    ...extra,
  } as Record<string, Record<string, unknown>[]>
}

const ASK = {
  accountId: 'acc',
  conversationId: 'conv',
  contactId: 'ct',
  userId: 'owner',
  productName: 'corte de CABELLO',
  settings: SETTINGS,
}

beforeEach(() => {
  vi.clearAllMocks()
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'w' })
  h.resolvePriceApprovers.mockResolvedValue(['boss', 'adm'])
  h.resolveAuditUserId.mockResolvedValue('cfg-owner')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('askPriceQuestion', () => {
  it('creates a pending question, sends the holding message and notifies approvers', async () => {
    const db = makeFakeDb(world())
    const ok = await askPriceQuestion(db as never, ASK)
    expect(ok).toBe(true)
    const q = db.tables.price_questions[0]
    expect(q).toMatchObject({
      account_id: 'acc',
      conversation_id: 'conv',
      contact_id: 'ct',
      conflict_id: 'cf1',
      product_name: 'Corte de cabello',
      status: 'pending',
      options: [50, 60],
    })
    expect(typeof q.next_check_at).toBe('string')
    const wait = new Date(q.next_check_at as string).getTime() - Date.now()
    expect(wait).toBeGreaterThan(9 * 60_000)
    expect(wait).toBeLessThanOrEqual(10 * 60_000)
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: HOLD, conversationId: 'conv', userId: 'owner', aiGenerated: true }),
    )
    const notes = db.tables.notifications
    expect(notes.map((n) => n.user_id)).toEqual(['boss', 'adm'])
    expect(notes[0]).toMatchObject({
      type: 'price_question',
      title: '💬 Ana pregunta el precio de Corte de cabello',
      conversation_id: 'conv',
    })
    expect(String(notes[0].body)).toContain('S/ 50')
    expect(String(notes[0].body)).toContain('S/ 60')
  })

  it('handoff mode pauses and assigns without asking', async () => {
    const db = makeFakeDb(world())
    const ok = await askPriceQuestion(db as never, {
      ...ASK,
      settings: { conflict_action: 'handoff', approver_timeout_minutes: 10 } as never,
    })
    expect(ok).toBe(true)
    expect(db.tables.price_questions).toHaveLength(0)
    expect(db.tables.conversations[0]).toMatchObject({ ai_autoreply_disabled: true, assigned_agent_id: 'boss' })
    expect(db.tables.notifications).toHaveLength(2)
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ text: HAND }))
  })

  it('reuses a pending question in the same conversation', async () => {
    const db = makeFakeDb(
      world({ price_questions: [{ id: 'q0', account_id: 'acc', conversation_id: 'conv', product_name: 'Corte de cabello', status: 'pending' }] }),
    )
    const ok = await askPriceQuestion(db as never, ASK)
    expect(ok).toBe(true)
    expect(db.tables.price_questions).toHaveLength(1)
    expect(db.tables.notifications).toHaveLength(0)
  })

  it('hands off instead of reusing a pending question about another product', async () => {
    const db = makeFakeDb(
      world({ price_questions: [{ id: 'q0', account_id: 'acc', conversation_id: 'conv', product_name: 'Tinte', status: 'pending' }] }),
    )
    expect(await askPriceQuestion(db as never, ASK)).toBe(true)
    expect(db.tables.price_questions).toHaveLength(1)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ text: HAND }))
    expect(h.engineSendText).not.toHaveBeenCalledWith(expect.objectContaining({ text: HOLD }))
    expect(db.tables.conversations[0]).toMatchObject({ ai_autoreply_disabled: true, assigned_agent_id: 'boss' })
    expect(db.tables.notifications[0]).toMatchObject({ title: '💬 Ana pregunta el precio de Corte de cabello' })
  })

  it('does not repeat the holding message when it was the last thing sent', async () => {
    const db = makeFakeDb(
      world({
        price_questions: [{ id: 'q0', account_id: 'acc', conversation_id: 'conv', product_name: 'Corte de Cabello', status: 'pending' }],
        messages: [{ conversation_id: 'conv', sender_type: 'bot', content_text: HOLD }],
      }),
    )
    expect(await askPriceQuestion(db as never, ASK)).toBe(true)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('returns false when the product has no open conflict', async () => {
    const db = makeFakeDb(world())
    expect(await askPriceQuestion(db as never, { ...ASK, productName: 'Tinte' })).toBe(false)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('returns false (never throws) when the question cannot be stored', async () => {
    const db = makeFakeDb(world(), { onInsert: () => ({ code: 'XX000' }) })
    expect(await askPriceQuestion(db as never, ASK)).toBe(false)
  })

  it('still succeeds when the holding message fails', async () => {
    h.engineSendText.mockRejectedValue(new Error('meta'))
    const db = makeFakeDb(world())
    expect(await askPriceQuestion(db as never, ASK)).toBe(true)
    expect(db.tables.notifications).toHaveLength(2)
  })
})

describe('answerPriceQuestion', () => {
  const pending = (extra: Record<string, unknown> = {}) => ({
    id: 'q1',
    account_id: 'acc',
    conversation_id: 'conv',
    contact_id: 'ct',
    product_name: 'Corte de cabello',
    options: [50, 60],
    status: 'pending',
    ...extra,
  })

  it('answers with the chosen price and messages the customer', async () => {
    const db = makeFakeDb(world({ price_questions: [pending()] }))
    const res = await answerPriceQuestion(db as never, { accountId: 'acc', questionId: 'q1', actorUserId: 'boss', price: 60 })
    expect(res).toEqual({ ok: true })
    expect(db.tables.price_questions[0]).toMatchObject({ status: 'answered', answer: 60, answered_by: 'boss', next_check_at: null })
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'El precio de Corte de cabello es S/ 60.', userId: 'cfg-owner', conversationId: 'conv' }),
    )
  })

  it('notifies the assignee instead when the 24h window is closed', async () => {
    const old = new Date(Date.now() - 30 * 3600_000).toISOString()
    const w = world({ price_questions: [pending()] })
    w.conversations = [{ id: 'conv', assigned_agent_id: 'agent9', last_inbound_at: old }]
    const db = makeFakeDb(w)
    const res = await answerPriceQuestion(db as never, { accountId: 'acc', questionId: 'q1', actorUserId: 'boss', price: 50 })
    expect(res).toEqual({ ok: true })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(db.tables.notifications).toHaveLength(1)
    expect(db.tables.notifications[0]).toMatchObject({ user_id: 'agent9', type: 'price_question' })
    expect(String(db.tables.notifications[0].body)).toContain('S/ 50')
  })

  it('take over pauses the AI and assigns the actor', async () => {
    const db = makeFakeDb(world({ price_questions: [pending()] }))
    const res = await answerPriceQuestion(db as never, { accountId: 'acc', questionId: 'q1', actorUserId: 'boss', takeOver: true })
    expect(res).toEqual({ ok: true })
    expect(db.tables.price_questions[0]).toMatchObject({ status: 'handed_off', answered_by: 'boss' })
    expect(db.tables.conversations[0]).toMatchObject({ ai_autoreply_disabled: true, assigned_agent_id: 'boss' })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('only approvers or admins', async () => {
    const db = makeFakeDb(world({ price_questions: [pending()] }))
    for (const actor of ['rando', 'viewer', 'ghost']) {
      expect(
        await answerPriceQuestion(db as never, { accountId: 'acc', questionId: 'q1', actorUserId: actor, price: 50 }),
      ).toEqual({ ok: false, error: 'forbidden' })
    }
    expect(db.tables.price_questions[0].status).toBe('pending')
    // an admin outside the approver list is still allowed
    h.resolvePriceApprovers.mockResolvedValue(['boss'])
    expect(
      await answerPriceQuestion(db as never, { accountId: 'acc', questionId: 'q1', actorUserId: 'adm', price: 50 }),
    ).toEqual({ ok: true })
  })

  it('second answer gets not_pending', async () => {
    const db = makeFakeDb(world({ price_questions: [pending()] }))
    const a = { accountId: 'acc', questionId: 'q1', actorUserId: 'boss', price: 50 }
    expect(await answerPriceQuestion(db as never, a)).toEqual({ ok: true })
    expect(await answerPriceQuestion(db as never, a)).toEqual({ ok: false, error: 'not_pending' })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('rejects unknown questions, other accounts and bad prices', async () => {
    const db = makeFakeDb(world({ price_questions: [pending()] }))
    expect(
      await answerPriceQuestion(db as never, { accountId: 'acc', questionId: 'nope', actorUserId: 'boss', price: 5 }),
    ).toEqual({ ok: false, error: 'not_found' })
    expect(
      await answerPriceQuestion(db as never, { accountId: 'other', questionId: 'q1', actorUserId: 'boss', price: 5 }),
    ).toEqual({ ok: false, error: 'not_found' })
    for (const price of [0, -3, NaN, undefined, 10000000]) {
      expect(
        await answerPriceQuestion(db as never, { accountId: 'acc', questionId: 'q1', actorUserId: 'boss', price }),
      ).toEqual({ ok: false, error: 'invalid_price' })
    }
    expect(db.tables.price_questions[0].status).toBe('pending')
  })
})
