import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getOnboardingState } from './state'

interface Call { table: string; method: string; args: unknown[] }
type Result = { count?: number | null; data?: unknown; error?: unknown }

function makeSupabase(results: Record<string, Result> = {}) {
  const calls: Call[] = []
  const client = {
    from(table: string) {
      let platform: unknown
      const result = (): Result =>
        results[`${table}:${platform}`] ?? results[table] ?? { count: 0, data: null, error: null }
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'limit']) {
        b[m] = (...args: unknown[]) => {
          calls.push({ table, method: m, args })
          if (m === 'eq' && args[0] === 'platform') platform = args[1]
          return b
        }
      }
      b.maybeSingle = async () => ({ data: result().data ?? null, error: result().error ?? null })
      b.then = (resolve: (v: unknown) => unknown) => {
        const r = result()
        return resolve({ count: r.count ?? 0, data: r.data ?? null, error: r.error ?? null })
      }
      return b
    },
  }
  return { client: client as unknown as SupabaseClient, calls }
}

const has = (calls: Call[], table: string, method: string, ...args: unknown[]) =>
  calls.some(
    (c) =>
      c.table === table &&
      c.method === method &&
      args.every((a, i) => JSON.stringify(c.args[i]) === JSON.stringify(a)),
  )

describe('getOnboardingState', () => {
  it('returns all false and memberCount 1 for an empty account', async () => {
    const { client } = makeSupabase()
    const { state, prefs } = await getOnboardingState(client, 'acct-1')
    expect(state).toEqual({
      whatsappConnected: false,
      templateDelivered: false,
      hasApprovedTemplate: false,
      googleCalendarActive: false,
      facebookConnected: false,
      instagramConnected: false,
      aiAutoReplyOn: false,
      hasSocialPost: false,
      memberCount: 1,
    })
    expect(prefs).toEqual({ dismissed: [], confirmed: [] })
  })

  it('filters google calendar by active=true', async () => {
    const { client, calls } = makeSupabase({ google_calendar_accounts: { count: 1 } })
    const { state } = await getOnboardingState(client, 'acct-1')
    expect(state.googleCalendarActive).toBe(true)
    expect(has(calls, 'google_calendar_accounts', 'eq', 'active', true)).toBe(true)
    expect(has(calls, 'google_calendar_accounts', 'eq', 'account_id', 'acct-1')).toBe(true)
  })

  it('requires is_active and auto_reply_enabled for ai_configs', async () => {
    const { client, calls } = makeSupabase({ ai_configs: { count: 1 } })
    const { state } = await getOnboardingState(client, 'acct-1')
    expect(state.aiAutoReplyOn).toBe(true)
    expect(has(calls, 'ai_configs', 'eq', 'is_active', true)).toBe(true)
    expect(has(calls, 'ai_configs', 'eq', 'auto_reply_enabled', true)).toBe(true)
  })

  it('counts only delivered/read template messages of the account', async () => {
    const { client, calls } = makeSupabase({ messages: { data: [{ id: 'm1' }] } })
    const { state } = await getOnboardingState(client, 'acct-1')
    expect(state.templateDelivered).toBe(true)
    const sel = calls.find((c) => c.table === 'messages' && c.method === 'select')!
    expect(String(sel.args[0])).toContain('conversations!inner')
    expect(sel.args[1]).toBeUndefined()
    expect(has(calls, 'messages', 'limit', 1)).toBe(true)
    expect(has(calls, 'messages', 'eq', 'content_type', 'template')).toBe(true)
    expect(has(calls, 'messages', 'in', 'status', ['delivered', 'read'])).toBe(true)
    expect(has(calls, 'messages', 'eq', 'conversations.account_id', 'acct-1')).toBe(true)
  })

  it('detects whatsapp, templates, social platforms, posts and members', async () => {
    const { client, calls } = makeSupabase({
      whatsapp_config: { count: 1 },
      message_templates: { count: 2 },
      social_posts: { count: 1 },
      profiles: { count: 3 },
    })
    const { state } = await getOnboardingState(client, 'acct-1')
    expect(state.whatsappConnected).toBe(true)
    expect(state.hasApprovedTemplate).toBe(true)
    expect(state.hasSocialPost).toBe(true)
    expect(state.memberCount).toBe(3)
    expect(has(calls, 'whatsapp_config', 'eq', 'status', 'connected')).toBe(true)
    expect(has(calls, 'message_templates', 'eq', 'status', 'APPROVED')).toBe(true)
    expect(has(calls, 'social_accounts', 'eq', 'platform', 'facebook')).toBe(true)
    expect(has(calls, 'social_accounts', 'eq', 'platform', 'instagram')).toBe(true)
  })

  it('templateDelivered is false when no message row comes back', async () => {
    const { client } = makeSupabase({ messages: { data: [] } })
    expect((await getOnboardingState(client, 'acct-1')).state.templateDelivered).toBe(false)
  })

  it('distinguishes instagram from facebook', async () => {
    const { client } = makeSupabase({ 'social_accounts:instagram': { count: 1 } })
    const { state } = await getOnboardingState(client, 'acct-1')
    expect(state.instagramConnected).toBe(true)
    expect(state.facebookConnected).toBe(false)
  })

  it('treats a failing query as false and does not throw', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { client } = makeSupabase({
      whatsapp_config: { count: 1, error: { message: 'boom' } },
      profiles: { count: 5, error: { message: 'boom' } },
    })
    const { state } = await getOnboardingState(client, 'acct-1')
    expect(state.whatsappConnected).toBe(false)
    expect(state.memberCount).toBe(1)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('reads prefs from accounts', async () => {
    const { client, calls } = makeSupabase({
      accounts: { data: { onboarding_dismissed: ['facebook'], onboarding_confirmed: ['payment'] } },
    })
    const { prefs } = await getOnboardingState(client, 'acct-1')
    expect(prefs).toEqual({ dismissed: ['facebook'], confirmed: ['payment'] })
    expect(has(calls, 'accounts', 'eq', 'id', 'acct-1')).toBe(true)
  })
})
