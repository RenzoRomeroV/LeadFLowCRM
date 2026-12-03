import { describe, it, expect } from 'vitest'
import { productsPromptText, paymentsPromptText, relevantPaymentForPrompt } from './prompt'
import type { PaymentMethod, PaymentSettings } from '@/types'

function settings(over: Partial<PaymentSettings> & { methods?: PaymentMethod[] } = {}): PaymentSettings & { methods: PaymentMethod[] } {
  return { enabled: true, bot_sends_methods: true, methods: [], ...over } as PaymentSettings & {
    methods: PaymentMethod[]
  }
}

describe('productsPromptText', () => {
  it('lists active products with price as the official prices', () => {
    const text = productsPromptText([
      { name: 'Corte', price: 10, currency: 'PEN' },
      { name: 'Tinte', price: 25.5, currency: 'USD', description: 'Color completo' },
    ])
    expect(text).toContain('- Corte: S/ 10.00 (PEN)')
    expect(text).toContain('- Tinte: $ 25.50 (USD)')
    expect(text).toContain('Color completo')
    expect(text).toContain('precios oficiales')
  })

  it('returns undefined without products', () => {
    expect(productsPromptText([])).toBeUndefined()
  })
})

describe('paymentsPromptText', () => {
  it('says nothing about payments when payments are off', () => {
    expect(paymentsPromptText({ settings: null, currentPayment: null })).toBeUndefined()
  })

  it('tells the bot to call the tool when it may send methods', () => {
    const text = paymentsPromptText({ settings: settings({ methods: [{} as PaymentMethod] }), currentPayment: null })
    expect(text).toContain('send_payment_methods')
  })

  it('tells the bot to hand off when payments are on but sending methods is off', () => {
    const text = paymentsPromptText({ settings: settings({ bot_sends_methods: false }), currentPayment: null })
    expect(text).toContain('[[HANDOFF]]')
    expect(text).not.toContain('send_payment_methods')
  })

  it('adds the current payment status line', () => {
    const review = paymentsPromptText({
      settings: settings(),
      currentPayment: { status: 'in_review', amount: null, expected_amount: 150, method_kind: null },
    })
    expect(review).toContain('en revisión')
    const done = paymentsPromptText({
      settings: settings(),
      currentPayment: { status: 'confirmed', amount: 150, expected_amount: 150, method_kind: 'yape' },
    })
    expect(done).toContain('El pago de S/ 150 por Yape fue confirmado por el equipo.')
  })

  it('never lets the bot say a payment was received', () => {
    for (const bot of [true, false]) {
      const text = paymentsPromptText({ settings: settings({ bot_sends_methods: bot }), currentPayment: null })
      expect(text).toContain('Nunca digas que un pago fue recibido')
    }
  })
})

describe('paymentsPromptText with no active methods', () => {
  it('uses the handoff text when bot_sends_methods is on but there are no methods', () => {
    const text = paymentsPromptText({ settings: settings(), currentPayment: null })
    expect(text).toContain('[[HANDOFF]]')
    expect(text).not.toContain('send_payment_methods')
  })
})

describe('relevantPaymentForPrompt', () => {
  const now = new Date('2026-11-29T12:00:00Z')
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString()
  const H = 3_600_000
  const D = 24 * H
  it('keeps a fresh confirmed payment', () => {
    const p = { status: 'confirmed', decided_at: ago(H), updated_at: ago(H) }
    expect(relevantPaymentForPrompt(p, now)).toBe(p)
  })
  it('drops a 4-day-old confirmed payment', () => {
    expect(relevantPaymentForPrompt({ status: 'confirmed', decided_at: ago(4 * D), updated_at: ago(H) }, now)).toBeNull()
  })
  it('falls back to updated_at when a confirmed or not_received payment has no decided_at', () => {
    const fresh = { status: 'confirmed', decided_at: null, updated_at: ago(H) }
    expect(relevantPaymentForPrompt(fresh, now)).toBe(fresh)
    const freshNr = { status: 'not_received', updated_at: ago(2 * H) }
    expect(relevantPaymentForPrompt(freshNr, now)).toBe(freshNr)
    expect(relevantPaymentForPrompt({ status: 'confirmed', decided_at: null, updated_at: ago(4 * D) }, now)).toBeNull()
    expect(relevantPaymentForPrompt({ status: 'confirmed', decided_at: null, updated_at: null }, now)).toBeNull()
  })
  it('keeps a 3-day-old in_review payment', () => {
    const p = { status: 'in_review', updated_at: ago(3 * D) }
    expect(relevantPaymentForPrompt(p, now)).toBe(p)
  })
  it('drops an 8-day-old awaiting payment', () => {
    expect(relevantPaymentForPrompt({ status: 'awaiting_voucher', updated_at: ago(8 * D) }, now)).toBeNull()
  })
})

describe('productsPromptText with price conflicts', () => {
  it('lists conflicted products without price or description', () => {
    const text = productsPromptText(
      [
        { name: 'Corte', price: 10, currency: 'PEN', description: 'desde S/ 10' },
        { name: 'Tinte', price: 25, currency: 'PEN' },
      ],
      ['corte'],
    )
    expect(text).toContain('- Corte: precio por confirmar (llama a confirm_price)')
    expect(text).not.toContain('S/ 10')
    expect(text).toContain('- Tinte: S/ 25.00 (PEN)')
  })
})
