import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flagLabelKey } from './flag-labels'

const FLAGS = [
  'not_a_voucher',
  'amount_mismatch',
  'amount_unreadable',
  'holder_mismatch',
  'date_not_today',
  'date_unreadable',
  'operation_unreadable',
  'operation_repeated',
]

function lookup(locale: string, key: string): unknown {
  const json = JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8'))
  return key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], json)
}

describe('flagLabelKey', () => {
  it('maps every evaluateVoucher flag to a message key that exists in es and en', () => {
    for (const flag of FLAGS) {
      const key = flagLabelKey(flag)
      expect(key).toBe(`Payments.flags.${flag}`)
      for (const locale of ['es', 'en']) {
        expect(typeof lookup(locale, key), `${locale}:${key}`).toBe('string')
      }
    }
  })

  it('falls back to a generic key for unknown flags', () => {
    const key = flagLabelKey('something_new')
    expect(key).toBe('Payments.flags.unknown')
    expect(typeof lookup('es', key)).toBe('string')
    expect(typeof lookup('en', key)).toBe('string')
  })
})

describe('repeated-operation warning copy', () => {
  it('has the banner keys in es and en', () => {
    for (const key of ['Payments.banner.repeatedWarning', 'Payments.banner.confirmAnyway']) {
      for (const locale of ['es', 'en']) {
        expect(typeof lookup(locale, key), `${locale}:${key}`).toBe('string')
      }
    }
    expect(lookup('es', 'Payments.banner.repeatedWarning')).toBe(
      'Este número de operación aparece en otro intento de pago. Revisa antes de confirmar.',
    )
  })
})
