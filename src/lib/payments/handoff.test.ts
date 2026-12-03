import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  engineSendText: vi.fn(),
  resolveApprovers: vi.fn(),
  notifyPaymentReview: vi.fn(),
  s: {
    conv: { assigned_agent_id: null as string | null },
    convUpdates: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.engineSendText }))
vi.mock('./config', () => ({ resolveApprovers: h.resolveApprovers }))
vi.mock('./notify', () => ({ notifyPaymentReview: h.notifyPaymentReview }))

import { handOffPayment } from './handoff'

function makeDb() {
  return {
    from: (table: string) => {
      const chain: Record<string, unknown> = {}
      chain.select = () => chain
      chain.eq = () => chain
      chain.update = (row: Record<string, unknown>) => {
        h.s.convUpdates.push(row)
        return chain
      }
      chain.then = (r: (v: unknown) => unknown) => r({ error: null })
      chain.maybeSingle = () =>
        Promise.resolve({
          data: table === 'contacts' ? { name: 'Ana', phone: '51999' } : h.s.conv,
          error: null,
        })
      return chain
    },
  } as never
}

const ARGS = {
  accountId: 'acc',
  conversationId: 'conv',
  contactId: 'ct',
  userId: 'owner',
  settings: { handoff_message: 'Te comunico con un asesor', approver_user_ids: ['u1'] } as never,
}

beforeEach(() => {
  vi.clearAllMocks()
  h.s.conv = { assigned_agent_id: null }
  h.s.convUpdates = []
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'w' })
  h.resolveApprovers.mockResolvedValue(['boss1', 'boss2'])
  h.notifyPaymentReview.mockResolvedValue(undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('handOffPayment', () => {
  it('messages the customer, pauses the AI, assigns the first approver and notifies them', async () => {
    await handOffPayment(makeDb(), ARGS)
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Te comunico con un asesor',
        conversationId: 'conv',
        userId: 'owner',
        aiGenerated: true,
      }),
    )
    expect(h.s.convUpdates[0]).toEqual({ ai_autoreply_disabled: true, assigned_agent_id: 'boss1' })
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        recipients: ['boss1', 'boss2'],
        title: '💬 Ana quiere pagar — atiéndelo',
      }),
    )
  })

  it('keeps an existing assignee', async () => {
    h.s.conv = { assigned_agent_id: 'agent9' }
    await handOffPayment(makeDb(), ARGS)
    expect(h.s.convUpdates[0]).toEqual({ ai_autoreply_disabled: true })
  })

  it('still pauses and notifies when the customer message fails, and never throws', async () => {
    h.engineSendText.mockRejectedValue(new Error('boom'))
    await expect(handOffPayment(makeDb(), ARGS)).resolves.toBeUndefined()
    expect(h.s.convUpdates).toHaveLength(1)
    expect(h.notifyPaymentReview).toHaveBeenCalled()
  })

  it('never throws even when everything fails', async () => {
    h.resolveApprovers.mockRejectedValue(new Error('db down'))
    const broken = {
      from: () => {
        throw new Error('db down')
      },
    } as never
    await expect(handOffPayment(broken, ARGS)).resolves.toBeUndefined()
  })
})
