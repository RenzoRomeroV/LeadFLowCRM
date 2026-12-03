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

import { sweepPriceQuestions } from './sweep'

const NOW = new Date('2026-11-29T12:00:00Z')

function world() {
  return {
    price_questions: [
      { id: 'q1', account_id: 'acc', conversation_id: 'conv', contact_id: 'ct', product_name: 'Corte', status: 'pending', next_check_at: '2026-11-29T11:00:00Z' },
      { id: 'q2', account_id: 'acc', conversation_id: 'conv2', contact_id: 'ct', product_name: 'Tinte', status: 'pending', next_check_at: '2026-11-29T13:00:00Z' },
    ],
    conversations: [
      { id: 'conv', assigned_agent_id: null, ai_autoreply_disabled: false },
      { id: 'conv2', assigned_agent_id: null, ai_autoreply_disabled: false },
    ],
    contacts: [{ id: 'ct', name: 'Ana', phone: '51999' }],
    notifications: [],
  } as Record<string, Record<string, unknown>[]>
}

beforeEach(() => {
  vi.clearAllMocks()
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'w' })
  h.resolvePriceApprovers.mockResolvedValue(['boss'])
  h.resolveAuditUserId.mockResolvedValue('cfg-owner')
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('sweepPriceQuestions', () => {
  it('hands off expired questions once', async () => {
    const db = makeFakeDb(world())
    expect(await sweepPriceQuestions(db as never, NOW)).toEqual({ handedOff: 1 })
    expect(db.tables.price_questions[0]).toMatchObject({ status: 'handed_off', next_check_at: null })
    expect(db.tables.price_questions[1].status).toBe('pending')
    expect(db.tables.conversations[0]).toMatchObject({ ai_autoreply_disabled: true, assigned_agent_id: 'boss' })
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Un asesor te confirma el precio en breve 🙌', conversationId: 'conv', userId: 'cfg-owner' }),
    )
    expect(db.tables.notifications).toHaveLength(1)
    expect(db.tables.notifications[0]).toMatchObject({ user_id: 'boss', type: 'price_question' })
    // a second run does nothing
    expect(await sweepPriceQuestions(db as never, NOW)).toEqual({ handedOff: 0 })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('sends the timeout message even with no approvers', async () => {
    h.resolvePriceApprovers.mockResolvedValue([])
    const db = makeFakeDb(world())
    expect(await sweepPriceQuestions(db as never, NOW)).toEqual({ handedOff: 1 })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('messages the customer when only assigned, but not when the AI is already paused', async () => {
    for (const [patch, sends] of [
      [{ assigned_agent_id: 'agent9' }, true],
      [{ ai_autoreply_disabled: true }, false],
    ] as const) {
      h.engineSendText.mockClear()
      const w = world()
      Object.assign(w.conversations[0], patch)
      const db = makeFakeDb(w)
      expect(await sweepPriceQuestions(db as never, NOW)).toEqual({ handedOff: 1 })
      expect(db.tables.price_questions[0].status).toBe('handed_off')
      expect(h.engineSendText).toHaveBeenCalledTimes(sends ? 1 : 0)
      expect(db.tables.notifications).toHaveLength(1)
    }
  })

  it('never throws', async () => {
    const db = {
      from: () => {
        throw new Error('boom')
      },
    }
    expect(await sweepPriceQuestions(db as never, NOW)).toEqual({ handedOff: 0 })
  })
})
