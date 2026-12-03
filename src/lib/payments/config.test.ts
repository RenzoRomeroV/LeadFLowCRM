import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PAYMENT_MESSAGES, loadPaymentSettings, resolveApprovers } from './config'

type Rows = Record<string, unknown[]>

// Minimal chainable fake: filters by eq/in, supports order, maybeSingle.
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
    q.order = (c: string) => {
      data = data.sort((a, b) => Number(a[c]) - Number(b[c]))
      return q
    }
    q.maybeSingle = async () => ({ data: data[0] ?? null, error: null })
    q.then = (res: (v: unknown) => unknown) => res({ data, error: null })
    return q
  }
  return { from } as unknown as SupabaseClient
}

const base = {
  account_id: 'a1',
  enabled: true,
  bot_sends_methods: false,
  ai_reviews_vouchers: false,
  approver_user_ids: [] as string[],
  backup_user_id: null,
  retry_minutes: 5,
  approver_timeout_minutes: 10,
  amount_tolerance: 0,
  confirm_stage_id: null,
  confirm_tag_id: null,
  pending_message: null,
  confirmed_message: 'Listo {nombre}',
  not_received_message: '',
  handoff_message: null,
  result_template_name: null,
  updated_at: '',
}

describe('loadPaymentSettings', () => {
  it('returns null when there is no row or it is disabled', async () => {
    expect(await loadPaymentSettings(makeDb({}), 'a1')).toBeNull()
    expect(
      await loadPaymentSettings(makeDb({ payment_settings: [{ ...base, enabled: false }] }), 'a1'),
    ).toBeNull()
  })

  it('fills empty messages with the defaults and keeps only active methods in order', async () => {
    const db = makeDb({
      payment_settings: [base],
      payment_methods: [
        { id: 'm2', account_id: 'a1', active: true, position: 2 },
        { id: 'm1', account_id: 'a1', active: true, position: 1 },
        { id: 'm3', account_id: 'a1', active: false, position: 0 },
        { id: 'mx', account_id: 'other', active: true, position: 0 },
      ],
    })
    const s = await loadPaymentSettings(db, 'a1')
    expect(s?.pending_message).toBe(DEFAULT_PAYMENT_MESSAGES.pending_message)
    expect(s?.not_received_message).toBe(DEFAULT_PAYMENT_MESSAGES.not_received_message)
    expect(s?.handoff_message).toBe(DEFAULT_PAYMENT_MESSAGES.handoff_message)
    expect(s?.confirmed_message).toBe('Listo {nombre}')
    expect(s?.methods.map((m) => m.id)).toEqual(['m1', 'm2'])
  })
})

describe('resolveApprovers', () => {
  const profiles = [
    { user_id: 'u-agent', account_id: 'a1', account_role: 'agent' },
    { user_id: 'u-viewer', account_id: 'a1', account_role: 'viewer' },
    { user_id: 'u-admin', account_id: 'a1', account_role: 'admin' },
    { user_id: 'u-owner', account_id: 'a1', account_role: 'owner' },
    { user_id: 'u-other', account_id: 'a2', account_role: 'agent' },
  ]

  it('resolveApprovers drops non-members and falls back to admins when empty', async () => {
    const db = makeDb({ profiles })
    const s = { ...base, approver_user_ids: ['u-agent', 'u-viewer', 'u-other', 'u-gone'] }
    expect(await resolveApprovers(db, 'a1', s)).toEqual(['u-agent'])
    const empty = { ...base, approver_user_ids: ['u-viewer', 'u-gone'] }
    expect((await resolveApprovers(db, 'a1', empty)).sort()).toEqual(['u-admin', 'u-owner'])
  })
})
