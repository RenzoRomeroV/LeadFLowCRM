import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb, type Respond } from '@/lib/prospecting/__fixtures__/fake-db'

const h = vi.hoisted(() => ({
  ctx: { accountId: 'acc-1', userId: 'user-1', role: 'admin', account: { id: 'acc-1', name: 'Solmit', leadsWebUserId: 'u-lw' } },
  db: null as unknown,
  minRole: [] as string[],
}))

vi.mock('@/lib/auth/account', async (orig) => {
  const actual = await orig<typeof import('@/lib/auth/account')>()
  return {
    ...actual,
    requireRole: vi.fn(async (min: string) => {
      h.minRole.push(min)
      const rank = ['viewer', 'agent', 'admin', 'owner']
      if (rank.indexOf(h.ctx.role) < rank.indexOf(min)) throw new actual.ForbiddenError()
      return h.ctx
    }),
  }
})
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => h.db }))

import { POST, GET } from './route'
import { PATCH } from './[id]/route'
import { PUT as PUT_SETTINGS, GET as GET_SETTINGS } from '../settings/route'

const QR = (text: string) => ({ type: 'QUICK_REPLY', text })
let template: Record<string, unknown> | null
let respond: Respond
let fake: ReturnType<typeof fakeDb>

beforeEach(() => {
  h.ctx.role = 'admin'
  template = {
    name: 'prospeccion_automatizacion',
    language: 'es',
    status: 'APPROVED',
    category: 'Marketing',
    body_text: 'Hola {{1}}, tienen {{2}} ⭐',
    buttons: [QR('Sí, quiero ver'), QR('No, gracias')],
  }
  respond = (c) => {
    if (c.table === 'message_templates') return { data: template }
    if (c.table === 'prospect_campaigns' && c.op === 'insert') return { data: { id: 'camp-1', status: 'draft' } }
    if (c.table === 'prospect_campaigns' && c.op === 'update') return { data: [{ id: 'camp-1' }] }
    if (c.table === 'prospect_campaigns' && c.op === 'select') return { data: [{ id: 'camp-1', name: 'C', status: 'running' }] }
    if (c.table === 'prospects' && c.op === 'select') return { data: [{ campaign_id: 'camp-1', status: 'sent' }, { campaign_id: 'camp-1', status: 'interested' }] }
    if (c.table === 'prospecting_settings' && c.op === 'select') return { data: null }
    return undefined
  }
  fake = fakeDb((c) => respond(c))
  h.db = fake.db
})

const post = (body: unknown) => POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }))
const patch = (body: unknown) =>
  PATCH(new Request('https://x.test', { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'camp-1' }) })
const put = (body: unknown) => PUT_SETTINGS(new Request('https://x.test', { method: 'PUT', body: JSON.stringify(body) }))

describe('POST /api/prospecting/campaigns', () => {
  it('creates a draft with an approved marketing template with two quick replies', async () => {
    const res = await post({ name: 'Barberías Miraflores', template_name: 'prospeccion_automatizacion', offer: 'automation' })
    expect(res.status).toBe(201)
    expect(fake.find('prospect_campaigns', 'insert')[0]!.payload).toMatchObject({
      account_id: 'acc-1',
      name: 'Barberías Miraflores',
      template_name: 'prospeccion_automatizacion',
      template_language: 'es',
      offer: 'automation',
      status: 'draft',
      created_by: 'user-1',
    })
  })

  it('explains why a template cannot be used', async () => {
    template = { ...template!, buttons: [QR('Sí')] }
    const res = await post({ name: 'X campaign', template_name: 'prospeccion_automatizacion', offer: 'automation' })
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'needs_two_quick_replies' })
    template = null
    expect((await post({ name: 'X campaign', template_name: 'nope', offer: 'web' })).status).toBe(404)
  })

  it('is admin only', async () => {
    h.ctx.role = 'viewer'
    expect((await post({ name: 'X campaign', template_name: 't', offer: 'web' })).status).toBe(403)
  })
})

describe('GET /api/prospecting/campaigns', () => {
  it('lists campaigns with counts per status', async () => {
    const res = await GET()
    expect(await res.json()).toMatchObject({ campaigns: [{ id: 'camp-1', counts: { sent: 1, interested: 1 } }] })
  })
})

describe('PATCH /api/prospecting/campaigns/[id]', () => {
  it('start runs the campaign and makes sure the account has pacing settings', async () => {
    const res = await patch({ action: 'start' })
    expect(res.status).toBe(200)
    expect(fake.find('prospect_campaigns', 'update')[0]!.payload).toMatchObject({ status: 'running' })
    expect(fake.find('prospecting_settings', 'upsert')[0]!.payload).toEqual({ account_id: 'acc-1' })
  })

  it('pause and finish', async () => {
    await patch({ action: 'pause' })
    await patch({ action: 'finish' })
    expect(fake.find('prospect_campaigns', 'update').map((c) => (c.payload as { status: string }).status)).toEqual(['paused', 'finished'])
    expect((await patch({ action: 'fly' })).status).toBe(400)
  })
})

describe('settings', () => {
  it('returns the defaults when the account has none yet', async () => {
    const res = await GET_SETTINGS()
    expect(await res.json()).toMatchObject({ interval_minutes: 5, daily_limit: 30, window_start: '09:00', window_end: '18:00', paused_reason: null })
  })

  it('validates and saves the pace', async () => {
    expect((await put({ interval_minutes: 5, daily_limit: 30, window_start: '18:00', window_end: '09:00', window_days: [1] })).status).toBe(400)
    expect((await put({ interval_minutes: 1, daily_limit: 30, window_start: '09:00', window_end: '18:00', window_days: [1] })).status).toBe(400)
    expect((await put({ interval_minutes: 5, daily_limit: 30, window_start: '09:00', window_end: '18:00', window_days: [] })).status).toBe(400)
    const ok = await put({ interval_minutes: 5, daily_limit: 50, window_start: '09:00', window_end: '18:00', window_days: [1, 2, 3, 4, 5, 6] })
    expect(ok.status).toBe(200)
    expect(fake.find('prospecting_settings', 'upsert')[0]!.payload).toMatchObject({ account_id: 'acc-1', daily_limit: 50 })
  })

  it('"Reanudar" clears an automatic pause, the failure streak, and restarts the rejection-rate window', async () => {
    await put({ resume: true })
    const payload = fake.find('prospecting_settings', 'upsert')[0]!.payload as Record<string, unknown>
    expect(payload).toMatchObject({ account_id: 'acc-1', paused_reason: null, paused_at: null, consecutive_failures: 0 })
    expect(typeof payload.rate_check_since).toBe('string')
  })
})
