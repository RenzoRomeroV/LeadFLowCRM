import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  loadPaymentSettings: vi.fn(),
  resolveApprovers: vi.fn(),
  loadAiConfig: vi.fn(),
  readVoucherImage: vi.fn(),
  engineSendText: vi.fn(),
  notifyPaymentReview: vi.fn(),
  state: {
    /** Results of successive open-payment lookups (last one repeats). */
    opens: [] as (Record<string, unknown> | null)[],
    last: null as Record<string, unknown> | null,
    known: [] as { operation_number: string }[],
    appendRow: { voucher_message_ids: [] as string[] },
    /** Rows the atomic claim update returns. */
    claimRows: [{ id: 'pay-1' }] as { id: string }[],
    insertError: null as { code?: string } | null,
    conversation: { assigned_agent_id: null } as { assigned_agent_id: string | null },
    inserts: [] as Record<string, unknown>[],
    updates: [] as { row: Record<string, unknown>; eqs: unknown[][] }[],
    convUpdates: [] as Record<string, unknown>[],
    order: [] as string[],
    selEqs: [] as unknown[][],
    selNeqs: [] as unknown[][],
  },
}))

vi.mock('./config', () => ({
  loadPaymentSettings: h.loadPaymentSettings,
  resolveApprovers: h.resolveApprovers,
}))
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: h.loadAiConfig }))
vi.mock('@/lib/ai/vision', () => ({ readVoucherImage: h.readVoucherImage }))
vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.engineSendText }))
vi.mock('./notify', () => ({ notifyPaymentReview: h.notifyPaymentReview }))

import { handleInboundPaymentImage } from './inbound-voucher'

function makeDb() {
  return {
    from: (table: string) => {
      const chain: Record<string, unknown> = {}
      let open = false
      let cols = ''
      for (const k of ['gte', 'not', 'order', 'limit', 'is']) chain[k] = () => chain
      chain.neq = (...a: unknown[]) => {
        h.state.selNeqs.push(a)
        return chain
      }
      chain.eq = (...a: unknown[]) => {
        h.state.selEqs.push(a)
        return chain
      }
      chain.in = () => {
        open = true
        return chain
      }
      chain.select = (c?: string) => {
        cols = c ?? ''
        return chain
      }
      if (table === 'contacts') {
        chain.maybeSingle = () => Promise.resolve({ data: { name: 'Ana', phone: '51999' }, error: null })
      } else if (table === 'conversations') {
        chain.maybeSingle = () => Promise.resolve({ data: h.state.conversation, error: null })
        chain.update = (row: Record<string, unknown>) => {
          h.state.convUpdates.push(row)
          return chain
        }
        chain.then = (r: (v: unknown) => unknown) => r({ error: null })
      } else {
        chain.maybeSingle = () => {
          if (open) {
            const o = h.state.opens.length > 1 ? h.state.opens.shift() : h.state.opens[0]
            return Promise.resolve({ data: o ?? null, error: null })
          }
          if (cols === 'voucher_message_ids') return Promise.resolve({ data: h.state.appendRow, error: null })
          return Promise.resolve({ data: h.state.last, error: null })
        }
        chain.insert = (row: Record<string, unknown>) => {
          h.state.inserts.push(row)
          return {
            select: () => ({
              single: () =>
                Promise.resolve(
                  h.state.insertError
                    ? { data: null, error: h.state.insertError }
                    : { data: { id: 'pay-new' }, error: null },
                ),
            }),
          }
        }
        chain.update = (row: Record<string, unknown>) => {
          const rec = { row, eqs: [] as unknown[][] }
          h.state.updates.push(rec)
          const u: Record<string, unknown> = {}
          u.eq = (...a: unknown[]) => {
            rec.eqs.push(a)
            return u
          }
          u.select = () => Promise.resolve({ data: h.state.claimRows, error: null })
          u.then = (r: (v: unknown) => unknown) => r({ error: null })
          return u
        }
        chain.then = (r: (v: unknown) => unknown) => r({ data: h.state.known, error: null })
      }
      return chain
    },
  } as never
}

const settings = {
  account_id: 'acc',
  enabled: true,
  ai_reviews_vouchers: false,
  approver_timeout_minutes: 10,
  amount_tolerance: 0,
  pending_message: 'Recibimos tu comprobante',
  methods: [{ kind: 'yape', holder_name: 'Ana Perez', phone: '999', active: true }],
}

const ARGS = {
  accountId: 'acc',
  conversationId: 'conv',
  contactId: 'contact',
  messageId: 'msg-uuid',
  mediaUrl: 'https://cdn/img.jpg',
  userId: 'owner',
}

const awaiting = {
  id: 'pay-1',
  status: 'awaiting_voucher',
  expected_amount: 50,
  voucher_message_ids: [],
  method_kind: 'yape',
}

beforeEach(() => {
  vi.clearAllMocks()
  h.state.opens = [null]
  h.state.appendRow = { voucher_message_ids: [] }
  h.state.claimRows = [{ id: 'pay-1' }]
  h.state.insertError = null
  h.state.last = null
  h.state.known = []
  h.state.conversation = { assigned_agent_id: null }
  h.state.inserts = []
  h.state.updates = []
  h.state.order = []
  h.state.selEqs = []
  h.state.selNeqs = []
  h.state.convUpdates = []
  h.loadPaymentSettings.mockResolvedValue({ ...settings })
  h.resolveApprovers.mockResolvedValue(['boss1', 'boss2'])
  h.loadAiConfig.mockResolvedValue({ provider: 'openai' })
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'w' })
  h.notifyPaymentReview.mockResolvedValue(undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
})


const aiOn = () => h.loadPaymentSettings.mockResolvedValue({ ...settings, ai_reviews_vouchers: true })
const okReading = {
  reading: {
    isVoucher: true,
    amount: 50,
    holderName: 'Ana Perez',
    paidAt: new Date().toISOString(),
    operationNumber: '222',
    app: 'yape',
  },
  totalTokens: 123,
}
const hoursAgo = (n: number) => new Date(Date.now() - n * 3600_000).toISOString()

describe('handleInboundPaymentImage', () => {
  it('ignores any image when payments are off', async () => {
    h.loadPaymentSettings.mockResolvedValue(null)
    h.state.opens = [awaiting]
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(false)
    expect(h.readVoucherImage).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.state.updates).toHaveLength(0)
  })

  it('ignores an image with no open payment and no recent payment', async () => {
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(false)
    expect(h.readVoucherImage).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.state.inserts).toHaveLength(0)
  })

  it('claims an awaiting payment atomically, messages the customer, pauses the AI, assigns and notifies', async () => {
    h.state.opens = [awaiting]
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
    const claim = h.state.updates[0]
    expect(claim.row).toMatchObject({ status: 'in_review', voucher_message_ids: ['msg-uuid'] })
    expect(typeof claim.row.next_check_at).toBe('string')
    expect(claim.eqs).toContainEqual(['status', 'awaiting_voucher'])
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Recibimos tu comprobante', conversationId: 'conv', userId: 'owner' }),
    )
    expect(h.state.convUpdates[0]).toMatchObject({ ai_autoreply_disabled: true, assigned_agent_id: 'boss1' })
    const n = h.notifyPaymentReview.mock.calls[0][1]
    expect(n.recipients).toEqual(['boss1', 'boss2'])
    expect(n.title).toBe('💰 Revisa el pago de Ana')
  })

  it('claims before calling vision', async () => {
    h.state.opens = [awaiting]
    aiOn()
    h.readVoucherImage.mockImplementation(async () => {
      h.state.order.push(`vision(updates=${h.state.updates.length})`)
      return okReading
    })
    await handleInboundPaymentImage(makeDb(), ARGS)
    expect(h.state.order).toEqual(['vision(updates=1)'])
    expect(h.readVoucherImage).toHaveBeenCalledWith(expect.anything(), 'https://cdn/img.jpg', { timeoutMs: 12000 })
  })

  it('stores the AI check and operation number when AI review is on', async () => {
    h.state.opens = [awaiting]
    h.state.known = [{ operation_number: '111' }]
    aiOn()
    h.readVoucherImage.mockResolvedValue(okReading)
    await handleInboundPaymentImage(makeDb(), ARGS)
    const upd = h.state.updates[1].row
    expect(upd.operation_number).toBe('222')
    expect((upd.ai_check as { flags: string[] }).flags).toEqual([])
    expect(h.notifyPaymentReview.mock.calls[0][1].body).toContain('La IA no vio nada raro')
    expect(console.info).toHaveBeenCalledWith(
      '[payments] voucher',
      expect.objectContaining({ accountId: 'acc', paymentId: 'pay-1', tokens: 123 }),
    )
  })

  it('looks up only the read operation number (same account, non-cancelled, not this payment) after vision', async () => {
    h.state.opens = [awaiting]
    h.state.known = [{ operation_number: '222' }]
    aiOn()
    h.readVoucherImage.mockResolvedValue(okReading)
    await handleInboundPaymentImage(makeDb(), ARGS)
    expect(h.state.selEqs).toContainEqual(['operation_number', '222'])
    expect(h.state.selEqs).toContainEqual(['account_id', 'acc'])
    expect(h.state.selNeqs).toContainEqual(['status', 'cancelled'])
    expect(h.state.selNeqs).toContainEqual(['id', 'pay-1'])
    const upd = h.state.updates[1].row
    expect((upd.ai_check as { flags: string[] }).flags).toEqual(['operation_repeated'])
  })

  it('does not look up operations when the reading has no operation number', async () => {
    h.state.opens = [awaiting]
    aiOn()
    h.readVoucherImage.mockResolvedValue({
      ...okReading,
      reading: { ...okReading.reading, operationNumber: null },
    })
    await handleInboundPaymentImage(makeDb(), ARGS)
    expect(h.state.selEqs.find((e) => e[0] === 'operation_number')).toBeUndefined()
  })

  it('skips the AI when review is off (no vision call)', async () => {
    h.state.opens = [awaiting]
    await handleInboundPaymentImage(makeDb(), ARGS)
    expect(h.readVoucherImage).not.toHaveBeenCalled()
    expect(h.state.updates).toHaveLength(1)
  })

  it('skips vision for a non-https media url', async () => {
    h.state.opens = [awaiting]
    aiOn()
    await handleInboundPaymentImage(makeDb(), { ...ARGS, mediaUrl: '/api/whatsapp/media/123' })
    expect(h.readVoucherImage).not.toHaveBeenCalled()
    expect(h.engineSendText).toHaveBeenCalled()
  })

  it('keeps going without ai_check when vision fails', async () => {
    h.state.opens = [awaiting]
    aiOn()
    h.readVoucherImage.mockRejectedValue(new Error('timeout'))
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
    expect(h.state.updates).toHaveLength(1)
    expect(h.engineSendText).toHaveBeenCalled()
    expect(h.notifyPaymentReview).toHaveBeenCalled()
  })

  it('adds a second image to the payment under review without losing concurrent ids and re-notifies', async () => {
    h.state.opens = [{ ...awaiting, status: 'in_review', voucher_message_ids: ['old'] }]
    h.state.appendRow = { voucher_message_ids: ['old', 'concurrent'] }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
    expect(h.state.updates[0].row).toEqual({ voucher_message_ids: ['old', 'concurrent', 'msg-uuid'] })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.readVoucherImage).not.toHaveBeenCalled()
    expect(h.notifyPaymentReview.mock.calls[0][1].title).toContain('Llegó otra imagen del comprobante de Ana')
  })

  it('appends instead of re-messaging when another image claimed the payment first', async () => {
    h.state.opens = [awaiting]
    h.state.claimRows = []
    h.state.appendRow = { voucher_message_ids: ['first'] }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.readVoucherImage).not.toHaveBeenCalled()
    expect(h.state.updates[1].row).toEqual({ voucher_message_ids: ['first', 'msg-uuid'] })
    expect(h.notifyPaymentReview.mock.calls[0][1].title).toContain('otra imagen')
  })

  it('opens a new in_review attempt when the last one was not_received within 24h', async () => {
    h.state.last = {
      ...awaiting,
      id: 'old',
      status: 'not_received',
      concept: 'Curso',
      deal_id: 'd1',
      methods_sent_at: hoursAgo(2),
      created_at: hoursAgo(3),
    }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
    expect(h.state.inserts[0]).toMatchObject({
      account_id: 'acc',
      conversation_id: 'conv',
      status: 'in_review',
      expected_amount: 50,
      concept: 'Curso',
      method_kind: 'yape',
      deal_id: 'd1',
      voucher_message_ids: ['msg-uuid'],
    })
    expect(typeof h.state.inserts[0].next_check_at).toBe('string')
    expect(h.engineSendText).toHaveBeenCalled()
  })

  it('appends to the winner when opening a new attempt hits the one-open-per-conversation index', async () => {
    h.state.last = { ...awaiting, id: 'old', status: 'not_received', methods_sent_at: hoursAgo(1) }
    h.state.insertError = { code: '23505' }
    h.state.opens = [null, { ...awaiting, id: 'winner', status: 'in_review', voucher_message_ids: ['w1'] }]
    h.state.appendRow = { voucher_message_ids: ['w1'] }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.state.updates[0].row).toEqual({ voucher_message_ids: ['w1', 'msg-uuid'] })
  })

  it('ignores an image after a confirmed payment', async () => {
    h.state.last = { ...awaiting, status: 'confirmed', methods_sent_at: hoursAgo(1) }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(false)
    expect(h.state.inserts).toHaveLength(0)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('ignores an image after a cancelled or voided payment', async () => {
    for (const status of ['cancelled', 'voided']) {
      h.state.last = { ...awaiting, status, methods_sent_at: hoursAgo(1) }
      expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(false)
    }
    expect(h.state.inserts).toHaveLength(0)
  })

  it('measures the reopen window from decided_at, not methods_sent_at', async () => {
    h.state.last = {
      ...awaiting,
      id: 'old',
      status: 'not_received',
      decided_at: hoursAgo(2),
      methods_sent_at: hoursAgo(30),
      created_at: hoursAgo(31),
    }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
    expect(h.state.inserts).toHaveLength(1)
  })

  it('does not reopen when decided_at is older than 24h even if methods were sent recently', async () => {
    h.state.last = {
      ...awaiting,
      status: 'not_received',
      decided_at: hoursAgo(30),
      methods_sent_at: hoursAgo(1),
      created_at: hoursAgo(31),
    }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(false)
    expect(h.state.inserts).toHaveLength(0)
  })

  it('ignores a not_received payment older than 24h', async () => {
    h.state.last = { ...awaiting, status: 'not_received', methods_sent_at: hoursAgo(30), created_at: hoursAgo(31) }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(false)
    expect(h.state.inserts).toHaveLength(0)
  })

  it('treats an awaiting payment older than 7 days as no open payment', async () => {
    h.state.opens = [{ ...awaiting, methods_sent_at: hoursAgo(8 * 24), created_at: hoursAgo(9 * 24) }]
    h.state.last = { ...awaiting, methods_sent_at: hoursAgo(8 * 24), created_at: hoursAgo(9 * 24) }
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(false)
    expect(h.state.updates).toHaveLength(0)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('still claims an awaiting payment sent 6 days ago', async () => {
    h.state.opens = [{ ...awaiting, methods_sent_at: hoursAgo(6 * 24) }]
    expect(await handleInboundPaymentImage(makeDb(), ARGS)).toBe(true)
  })

  it('keeps the current assignee when the conversation is already assigned', async () => {
    h.state.opens = [awaiting]
    h.state.conversation = { assigned_agent_id: 'agent9' }
    await handleInboundPaymentImage(makeDb(), ARGS)
    expect(h.state.convUpdates[0]).toEqual({ ai_autoreply_disabled: true })
  })
})
