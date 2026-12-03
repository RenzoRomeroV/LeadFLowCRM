import { describe, it, expect, beforeEach } from 'vitest'
import { voidPayment } from './void'

const s = {
  role: 'admin' as string | null,
  exists: true,
  updateRows: [{ id: 'pay-1' }] as { id: string }[],
  updateError: null as unknown,
  updates: [] as Record<string, unknown>[],
  eqs: [] as unknown[][],
  tables: [] as string[],
}

function makeDb() {
  return {
    from: (table: string) => {
      s.tables.push(table)
      let op = 'select'
      const chain: Record<string, unknown> = {}
      const result = () => {
        if (table === 'profiles') return { data: s.role ? { account_role: s.role } : null, error: null }
        if (table === 'payments' && op === 'update') return { data: s.updateError ? null : s.updateRows, error: s.updateError }
        if (table === 'payments') return { data: s.exists ? { id: 'pay-1' } : null, error: null }
        return { data: null, error: null }
      }
      chain.eq = (...a: unknown[]) => {
        s.eqs.push([table, op, ...a])
        return chain
      }
      chain.select = () => chain
      chain.update = (row: Record<string, unknown>) => {
        op = 'update'
        s.updates.push(row)
        return chain
      }
      chain.maybeSingle = () => Promise.resolve(result())
      chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(res, rej)
      return chain
    },
  } as never
}

const args = { accountId: 'acc', paymentId: 'pay-1', actorUserId: 'u1' }

describe('voidPayment', () => {
  beforeEach(() => {
    s.role = 'admin'
    s.exists = true
    s.updateRows = [{ id: 'pay-1' }]
    s.updateError = null
    s.updates = []
    s.eqs = []
    s.tables = []
  })

  it('anula un pago confirmado con update condicional y no toca otras tablas', async () => {
    const r = await voidPayment(makeDb(), args)
    expect(r).toEqual({ ok: true })
    expect(s.updates).toHaveLength(1)
    expect(s.updates[0]).toMatchObject({ status: 'voided', voided_by: 'u1' })
    expect(typeof s.updates[0].voided_at).toBe('string')
    expect(s.eqs).toContainEqual(['payments', 'update', 'status', 'confirmed'])
    expect(s.eqs).toContainEqual(['payments', 'update', 'account_id', 'acc'])
    expect(s.tables.every((t) => t === 'profiles' || t === 'payments')).toBe(true)
  })

  it('owner tambien puede', async () => {
    s.role = 'owner'
    expect((await voidPayment(makeDb(), args)).ok).toBe(true)
  })

  it('un agente no puede, aunque sea encargado', async () => {
    s.role = 'agent'
    expect(await voidPayment(makeDb(), args)).toEqual({ ok: false, error: 'forbidden' })
    expect(s.updates).toHaveLength(0)
  })

  it('sin perfil en la cuenta: forbidden', async () => {
    s.role = null
    expect(await voidPayment(makeDb(), args)).toEqual({ ok: false, error: 'forbidden' })
  })

  it('pago inexistente (o de otra cuenta): not_found', async () => {
    s.exists = false
    expect(await voidPayment(makeDb(), args)).toEqual({ ok: false, error: 'not_found' })
    expect(s.updates).toHaveLength(0)
  })

  it('si ya no esta confirmado (carrera) devuelve not_confirmed', async () => {
    s.updateRows = []
    expect(await voidPayment(makeDb(), args)).toEqual({ ok: false, error: 'not_confirmed' })
  })

  it('error de base de datos: not_confirmed', async () => {
    s.updateError = { message: 'x' }
    expect(await voidPayment(makeDb(), args)).toEqual({ ok: false, error: 'not_confirmed' })
  })
})
