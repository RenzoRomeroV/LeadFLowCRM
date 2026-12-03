import { describe, it, expect } from 'vitest'
import { evaluateVoucher } from './evaluate-voucher'

const now = new Date('2026-11-29T20:00:00Z') // 15:00 Lima
const reading = {
  isVoucher: true,
  amount: 150,
  holderName: 'SOSAZ S.A.*',
  paidAt: '2026-11-29T14:30:00-05:00',
  operationNumber: '12345678',
  app: 'yape' as const,
}
const expectBase = {
  holderNames: ['Sosaz SA'],
  expectedAmount: 150,
  tolerance: 1,
  now,
  knownOperationNumbers: [] as string[],
}

describe('evaluateVoucher', () => {
  it('no flags when amount, holder, date and new operation match', () => {
    const r = evaluateVoucher(reading, expectBase)
    expect(r.flags).toEqual([])
    expect(r.amount).toBe(150)
    expect(r).not.toHaveProperty('isVoucher')
  })

  it('flags amount outside tolerance', () => {
    expect(evaluateVoucher({ ...reading, amount: 160 }, expectBase).flags).toEqual(['amount_mismatch'])
    expect(evaluateVoucher({ ...reading, amount: 150.5 }, expectBase).flags).toEqual([])
    expect(evaluateVoucher({ ...reading, amount: null }, expectBase).flags).toEqual(['amount_unreadable'])
  })

  it('holder match ignores accents, case and trailing symbols', () => {
    expect(evaluateVoucher({ ...reading, holderName: 'SOSAZ S.A.*' }, expectBase).flags).toEqual([])
    expect(
      evaluateVoucher(
        { ...reading, holderName: 'JOSÉ PÉREZ' },
        { ...expectBase, holderNames: ['x', 'Jose Perez'] },
      ).flags,
    ).toEqual([])
    expect(evaluateVoucher({ ...reading, holderName: 'Otro' }, expectBase).flags).toEqual(['holder_mismatch'])
  })

  it('holder match is token containment, order-insensitive, in both directions', () => {
    const f = (holderName: string, holderNames: string[]) =>
      evaluateVoucher({ ...reading, holderName }, { ...expectBase, holderNames }).flags
    expect(f('Juan P. Perez L.', ['Juan Pablo Perez Lopez'])).toEqual([])
    expect(f('Juan Pablo Perez Lopez', ['Juan P. Perez L.'])).toEqual([])
    expect(f('SOSAZ SAC', ['Sosaz S.A.C.'])).toEqual([])
    expect(f('Perez Juan', ['Juan Perez'])).toEqual([])
    expect(f('Maria Gomez', ['Juan Pablo Perez Lopez'])).toEqual(['holder_mismatch'])
    expect(f('Juan Gomez', ['Juan Pablo Perez Lopez'])).toEqual(['holder_mismatch'])
    expect(f('Juan Juan', ['Juan Perez'])).toEqual(['holder_mismatch'])
  })

  it('flags a date that is not today in Lima', () => {
    // 02:00Z on the 30th is still the 29th in Lima -> ok
    expect(evaluateVoucher({ ...reading, paidAt: '2026-11-30T02:00:00Z' }, expectBase).flags).toEqual([])
    expect(evaluateVoucher({ ...reading, paidAt: '2026-11-28T14:00:00-05:00' }, expectBase).flags).toEqual([
      'date_not_today',
    ])
    expect(evaluateVoucher({ ...reading, paidAt: null }, expectBase).flags).toEqual(['date_unreadable'])
  })

  it('treats a naive paid_at as Lima time', () => {
    const lateNow = new Date('2026-11-29T20:00:00-05:00')
    expect(evaluateVoucher({ ...reading, paidAt: '2026-11-29T01:30:00' }, { ...expectBase, now: lateNow }).flags).toEqual([])
    expect(evaluateVoucher({ ...reading, paidAt: '2026-11-29' }, { ...expectBase, now: lateNow }).flags).toEqual([])
    expect(evaluateVoucher({ ...reading, paidAt: '2026-11-28T23:30:00' }, { ...expectBase, now: lateNow }).flags).toEqual(['date_not_today'])
  })

  it('flags a repeated operation number', () => {
    const r = evaluateVoucher(reading, { ...expectBase, knownOperationNumbers: ['12345678'] })
    expect(r.flags).toEqual(['operation_repeated'])
    expect(evaluateVoucher({ ...reading, operationNumber: null }, expectBase).flags).toEqual([
      'operation_unreadable',
    ])
  })

  it('flags not_a_voucher', () => {
    const r = evaluateVoucher({ ...reading, isVoucher: false, amount: null }, expectBase)
    expect(r.flags).toEqual(['not_a_voucher'])
  })
})
