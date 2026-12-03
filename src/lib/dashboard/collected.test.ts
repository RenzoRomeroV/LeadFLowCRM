import { describe, it, expect } from 'vitest'
import { monthlyCollected, monthStartUtcIso } from './collected'

const p = (o: Partial<{ status: string; amount: number | null; confirmed_at: string | null; currency: string }>) => ({
  status: 'confirmed',
  amount: 100,
  confirmed_at: '2026-11-10T15:00:00Z',
  currency: 'PEN',
  ...o,
})

describe('monthlyCollected', () => {
  const now = new Date('2026-11-29T12:00:00Z')

  it('suma por moneda solo los confirmados del mes', () => {
    const r = monthlyCollected(
      [p({}), p({ amount: 50.5 }), p({ currency: 'USD', amount: 20 }), p({ status: 'voided' }), p({ status: 'in_review' })],
      now,
    )
    expect(r).toEqual({ PEN: 150.5, USD: 20 })
  })

  it('excluye otros meses', () => {
    const r = monthlyCollected([p({ confirmed_at: '2026-10-20T15:00:00Z' }), p({ confirmed_at: '2026-12-02T15:00:00Z' })], now)
    expect(r).toEqual({})
  })

  it('borde de inicio de mes: 04:59Z sigue siendo octubre en Lima, 05:00Z ya es noviembre', () => {
    const r = monthlyCollected(
      [p({ confirmed_at: '2026-11-01T04:59:59Z', amount: 1 }), p({ confirmed_at: '2026-11-01T05:00:00Z', amount: 10 })],
      now,
    )
    expect(r).toEqual({ PEN: 10 })
  })

  it('borde de fin de mes: 2026-12-01T04:59Z aun es noviembre en Lima', () => {
    const r = monthlyCollected(
      [p({ confirmed_at: '2026-12-01T04:59:59Z', amount: 7 }), p({ confirmed_at: '2026-12-01T05:00:00Z', amount: 9 })],
      now,
    )
    expect(r).toEqual({ PEN: 7 })
  })

  it('ahora en la medianoche UTC del 1 sigue siendo el mes anterior en Lima', () => {
    const justAfterUtcMidnight = new Date('2026-12-01T00:30:00Z') // 19:30 del 30/11 en Lima
    const r = monthlyCollected([p({ confirmed_at: '2026-11-30T20:00:00Z', amount: 5 })], justAfterUtcMidnight)
    expect(r).toEqual({ PEN: 5 })
  })

  it('ignora confirmados sin fecha o sin monto', () => {
    expect(monthlyCollected([p({ confirmed_at: null }), p({ amount: null })], now)).toEqual({})
  })

  it('redondea a centavos', () => {
    expect(monthlyCollected([p({ amount: 0.1 }), p({ amount: 0.2 })], now)).toEqual({ PEN: 0.3 })
  })
})

describe('monthStartUtcIso', () => {
  it('devuelve el inicio del mes de Lima (05:00Z)', () => {
    expect(monthStartUtcIso(new Date('2026-11-29T12:00:00Z'))).toBe('2026-11-01T05:00:00.000Z')
    expect(monthStartUtcIso(new Date('2026-12-01T00:30:00Z'))).toBe('2026-11-01T05:00:00.000Z')
    expect(monthStartUtcIso(new Date('2026-12-01T05:00:00Z'))).toBe('2026-12-01T05:00:00.000Z')
  })
})
