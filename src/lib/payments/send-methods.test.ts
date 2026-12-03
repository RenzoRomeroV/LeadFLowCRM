import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { PaymentMethod, PaymentSettings } from '@/types'

const h = vi.hoisted(() => ({
  engineSendMedia: vi.fn(),
  engineSendText: vi.fn(),
  state: {
    deal: null as { id: string; value: number } | null,
    /** Results of successive open-payment lookups (the last one repeats). */
    currents: [null] as ({ id: string; status?: string; expected_amount: number | null } | null)[],
    insertError: null as { code?: string } | null,
    inArgs: [] as unknown[][],
    inserts: [] as Record<string, unknown>[],
    updates: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/flows/meta-send', () => ({
  engineSendMedia: h.engineSendMedia,
  engineSendText: h.engineSendText,
}))
vi.mock('./config', () => ({ publicQrUrl: (p: string) => `https://cdn/${p}` }))

import { sendPaymentMethods } from './send-methods'

function makeDb() {
  return {
    from: (table: string) => {
      const chain: Record<string, unknown> = {}
      for (const k of ['select', 'eq', 'order', 'limit']) chain[k] = () => chain
      chain.in = (...a: unknown[]) => {
        h.state.inArgs.push(a)
        return chain
      }
      if (table === 'deals') {
        chain.maybeSingle = () => Promise.resolve({ data: h.state.deal, error: null })
        return chain
      }
      // payments
      chain.maybeSingle = () => {
        const c = h.state.currents.length > 1 ? h.state.currents.shift() : h.state.currents[0]
        return Promise.resolve({ data: c ?? null, error: null })
      }
      chain.insert = (row: Record<string, unknown>) => {
        h.state.inserts.push(row)
        return Promise.resolve({ error: h.state.insertError })
      }
      chain.update = (row: Record<string, unknown>) => {
        h.state.updates.push(row)
        return { eq: () => Promise.resolve({ error: null }) }
      }
      return chain
    },
  } as never
}

function method(over: Partial<PaymentMethod>): PaymentMethod {
  return {
    id: 'm',
    account_id: 'a',
    kind: 'yape',
    phone: '999111222',
    holder_name: 'Ana Perez',
    qr_image_path: 'qr/yape.png',
    instructions: null,
    active: true,
    position: 0,
    ...over,
  } as PaymentMethod
}

const YAPE = method({})
const PLIN = method({ id: 'p', kind: 'plin', phone: '988777666', holder_name: 'Luis', qr_image_path: null })

function args(over: Record<string, unknown> = {}) {
  return {
    accountId: 'a',
    conversationId: 'c',
    contactId: 'ct',
    userId: 'u',
    settings: { methods: [YAPE, PLIN] } as unknown as PaymentSettings & { methods: PaymentMethod[] },
    amount: null as number | null,
    concept: null as string | null,
    method: null as 'yape' | 'plin' | null,
    ...over,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  h.state.deal = null
  h.state.currents = [null]
  h.state.insertError = null
  h.state.inArgs = []
  h.state.inserts = []
  h.state.updates = []
  h.engineSendMedia.mockResolvedValue({ whatsapp_message_id: 'w' })
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'w' })
})

describe('sendPaymentMethods', () => {
  it('sends only the requested method', async () => {
    expect(await sendPaymentMethods(makeDb(), args({ method: 'yape' }))).toBe(true)
    expect(h.engineSendMedia).toHaveBeenCalledTimes(1)
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.engineSendMedia.mock.calls[0][0]).toMatchObject({ kind: 'image', link: 'https://cdn/qr/yape.png' })
    expect(h.state.inserts[0].method_kind).toBe('yape')
  })

  it('sends every active method when none was requested (no QR goes as text)', async () => {
    await sendPaymentMethods(makeDb(), args())
    expect(h.engineSendMedia).toHaveBeenCalledTimes(1)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
    expect(h.state.inserts[0].method_kind).toBeNull()
  })

  it('caption includes holder, amount and concept', async () => {
    await sendPaymentMethods(makeDb(), args({ method: 'yape', amount: 150, concept: 'Corte' }))
    const caption = h.engineSendMedia.mock.calls[0][0].caption as string
    expect(caption).toContain('*Ana Perez*')
    expect(caption).toContain('999111222')
    expect(caption).toContain('Monto: S/ 150')
    expect(caption).toContain('Concepto: Corte')
  })

  it('creates an awaiting_voucher payment with expected amount, falling back to the open deal value', async () => {
    h.state.deal = { id: 'd1', value: 80 }
    await sendPaymentMethods(makeDb(), args({ method: 'yape' }))
    expect(h.state.inserts[0]).toMatchObject({
      status: 'awaiting_voucher',
      expected_amount: 80,
      deal_id: 'd1',
      conversation_id: 'c',
      account_id: 'a',
    })
    expect(h.state.inserts[0].methods_sent_at).toBeTruthy()
  })

  it('reuses the current open payment instead of creating another', async () => {
    h.state.currents = [{ id: 'pay1', status: 'awaiting_voucher', expected_amount: 50 }]
    await sendPaymentMethods(makeDb(), args({ method: 'yape', amount: 70 }))
    expect(h.state.inserts).toHaveLength(0)
    expect(h.state.updates[0]).toMatchObject({ expected_amount: 70 })
  })

  it('looks up awaiting_voucher and in_review payments as the open one', async () => {
    await sendPaymentMethods(makeDb(), args({ method: 'yape' }))
    expect(h.state.inArgs).toContainEqual(['status', ['awaiting_voucher', 'in_review']])
  })

  it('only refreshes methods_sent_at on a payment already in review (never status or amount)', async () => {
    h.state.currents = [{ id: 'pay1', status: 'in_review', expected_amount: 50 }]
    expect(await sendPaymentMethods(makeDb(), args({ method: 'yape', amount: 70, concept: 'X' }))).toBe(true)
    expect(h.state.inserts).toHaveLength(0)
    expect(h.state.updates).toEqual([{ methods_sent_at: expect.any(String) }])
  })

  it('patches the winner when the insert hits the one-open-per-conversation index', async () => {
    h.state.insertError = { code: '23505' }
    h.state.currents = [null, { id: 'winner', status: 'in_review', expected_amount: 50 }]
    expect(await sendPaymentMethods(makeDb(), args({ method: 'yape' }))).toBe(true)
    expect(h.state.inserts).toHaveLength(1)
    expect(h.state.updates).toEqual([{ methods_sent_at: expect.any(String) }])
  })

  it('returns false and never throws when sending fails', async () => {
    h.engineSendMedia.mockRejectedValue(new Error('boom'))
    h.engineSendText.mockRejectedValue(new Error('boom'))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(sendPaymentMethods(makeDb(), args())).resolves.toBe(false)
    expect(h.state.inserts).toHaveLength(0)
    spy.mockRestore()
  })
})
