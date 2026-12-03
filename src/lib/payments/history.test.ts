import { describe, it, expect } from 'vitest'
import type { PaymentStatus } from '@/types'
import { sortPaymentsForHistory, canVoid, historyActor, historyAmount, voidErrorInfo } from './history'

const base = {
  id: 'a',
  status: 'confirmed' as PaymentStatus,
  created_at: '2026-11-01T10:00:00Z',
  amount: 80 as number | null,
  expected_amount: 100 as number | null,
  confirmed_by: 'u1' as string | null,
  confirmed_at: '2026-11-01T11:00:00Z' as string | null,
  voided_by: null as string | null,
  voided_at: null as string | null,
}

describe('history helpers', () => {
  it('ordena de mas reciente a mas antiguo sin mutar', () => {
    const list = [
      { ...base, id: 'old', created_at: '2026-10-01T00:00:00Z' },
      { ...base, id: 'new', created_at: '2026-11-05T00:00:00Z' },
    ]
    expect(sortPaymentsForHistory(list).map((x) => x.id)).toEqual(['new', 'old'])
    expect(list[0].id).toBe('old')
  })

  it('solo se anula un pago confirmado y solo lo hace un admin', () => {
    expect(canVoid(base, true)).toBe(true)
    expect(canVoid(base, false)).toBe(false)
    expect(canVoid({ ...base, status: 'voided' }, true)).toBe(false)
    expect(canVoid({ ...base, status: 'in_review' }, true)).toBe(false)
  })

  it('actor: anulado gana sobre confirmado', () => {
    expect(historyActor(base)).toEqual({ kind: 'confirmed', userId: 'u1', at: '2026-11-01T11:00:00Z' })
    expect(historyActor({ ...base, status: 'voided', voided_by: 'u2', voided_at: '2026-11-02T00:00:00Z' })).toEqual({
      kind: 'voided',
      userId: 'u2',
      at: '2026-11-02T00:00:00Z',
    })
    expect(historyActor({ ...base, status: 'in_review', confirmed_by: null, confirmed_at: null })).toBeNull()
  })

  it('monto mostrado: el confirmado, si no el esperado', () => {
    expect(historyAmount(base)).toBe(80)
    expect(historyAmount({ ...base, amount: null })).toBe(100)
    expect(historyAmount({ ...base, amount: null, expected_amount: null })).toBeNull()
  })
})

describe('voidErrorInfo', () => {
  it('maps route errors to specific messages and refresh', () => {
    expect(voidErrorInfo('not_confirmed')).toEqual({ key: 'voidNotConfirmed', refresh: true })
    expect(voidErrorInfo('not_found')).toEqual({ key: 'voidNotFound', refresh: true })
    expect(voidErrorInfo('forbidden')).toEqual({ key: 'voidForbidden', refresh: false })
  })
  it('falls back to the generic message', () => {
    expect(voidErrorInfo(undefined)).toEqual({ key: 'voidFailed', refresh: false })
    expect(voidErrorInfo('boom')).toEqual({ key: 'voidFailed', refresh: false })
  })
})
