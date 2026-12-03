import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { loadPriceSettings, resolvePriceApprovers, shouldIncludeProducts } from './config'
import type { PriceSettings } from '@/types'

type Rows = Record<string, unknown[]>

function makeDb(rows: Rows): SupabaseClient {
  const from = (table: string) => {
    let data = [...(rows[table] ?? [])] as Record<string, unknown>[]
    const q: Record<string, unknown> = {}
    q.select = () => q
    q.eq = (c: string, v: unknown) => {
      data = data.filter((r) => r[c] === v)
      return q
    }
    q.in = (c: string, v: unknown[]) => {
      data = data.filter((r) => v.includes(r[c]))
      return q
    }
    q.maybeSingle = async () => ({ data: data[0] ?? null, error: null })
    q.then = (res: (v: unknown) => unknown) => res({ data, error: null })
    return q
  }
  return { from } as unknown as SupabaseClient
}

const settings: PriceSettings = {
  account_id: 'a1',
  use_products: false,
  verify_prices: true,
  conflict_action: 'ask_approver',
  approver_timeout_minutes: 10,
  last_scan_at: null,
  updated_at: '',
}

describe('loadPriceSettings', () => {
  it('null without a row', async () => {
    expect(await loadPriceSettings(makeDb({}), 'a1')).toBeNull()
  })
  it('logs a [prices] error and returns null when the query fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const q: Record<string, unknown> = {}
    q.select = () => q
    q.eq = () => q
    q.maybeSingle = async () => ({ data: null, error: { message: 'boom' } })
    const db = { from: () => q } as unknown as SupabaseClient
    expect(await loadPriceSettings(db, 'a1')).toBeNull()
    expect(err).toHaveBeenCalledWith(expect.stringContaining('[prices]'), { message: 'boom' })
    err.mockRestore()
  })

  it('returns the stored row', async () => {
    const row = { ...settings, use_products: true }
    expect(await loadPriceSettings(makeDb({ ai_price_settings: [row] }), 'a1')).toEqual(row)
  })
})

describe('shouldIncludeProducts', () => {
  it('includes products only with use_products or payments on', () => {
    expect(shouldIncludeProducts(null, false)).toBe(false)
    expect(shouldIncludeProducts(settings, false)).toBe(false)
    expect(shouldIncludeProducts({ ...settings, use_products: true }, false)).toBe(true)
    expect(shouldIncludeProducts(null, true)).toBe(true)
    expect(shouldIncludeProducts(settings, true)).toBe(true)
  })
})

describe('resolvePriceApprovers', () => {
  const profiles = [
    { account_id: 'a1', user_id: 'owner', account_role: 'owner' },
    { account_id: 'a1', user_id: 'adm', account_role: 'admin' },
    { account_id: 'a1', user_id: 'ag', account_role: 'agent' },
    { account_id: 'a1', user_id: 'viewer', account_role: 'viewer' },
  ]

  it('approvers fall back from payment approvers to the handoff agent to admins', async () => {
    // 1. aprobadores de cobros válidos
    expect(
      await resolvePriceApprovers(
        makeDb({
          profiles,
          payment_settings: [{ account_id: 'a1', approver_user_ids: ['ag', 'gone'] }],
          ai_configs: [{ account_id: 'a1', handoff_agent_id: 'adm' }],
        }),
        'a1',
      ),
    ).toEqual(['ag'])
    // 2. sin aprobadores válidos: agente de traspaso
    expect(
      await resolvePriceApprovers(
        makeDb({
          profiles,
          payment_settings: [{ account_id: 'a1', approver_user_ids: ['gone'] }],
          ai_configs: [{ account_id: 'a1', handoff_agent_id: 'ag' }],
        }),
        'a1',
      ),
    ).toEqual(['ag'])
    // un visor como agente de traspaso no cuenta
    expect(
      await resolvePriceApprovers(
        makeDb({ profiles, ai_configs: [{ account_id: 'a1', handoff_agent_id: 'viewer' }] }),
        'a1',
      ),
    ).toEqual(['owner', 'adm'])
    // 3. owners/admins
    expect(await resolvePriceApprovers(makeDb({ profiles }), 'a1')).toEqual(['owner', 'adm'])
  })
})
