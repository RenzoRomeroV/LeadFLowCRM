import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb, type Respond } from '@/lib/prospecting/__fixtures__/fake-db'

const h = vi.hoisted(() => ({
  ctx: { accountId: 'acc-1', userId: 'user-1', role: 'agent', account: { id: 'acc-1', name: 'Solmit', leadsWebUserId: 'u-lw' } },
  db: null as unknown,
  resolveConversationByPhone: vi.fn(),
  ensureDealForInbound: vi.fn(),
  optOutProspect: vi.fn(),
  tagContact: vi.fn(),
  resolveAuditUserId: vi.fn(),
}))

vi.mock('@/lib/auth/account', async (orig) => {
  const actual = await orig<typeof import('@/lib/auth/account')>()
  return { ...actual, requireRole: vi.fn(async () => h.ctx) }
})
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => h.db }))
vi.mock('@/lib/whatsapp/resolve-conversation', () => ({ resolveConversationByPhone: h.resolveConversationByPhone }))
vi.mock('@/lib/pipelines/auto-deal', () => ({ ensureDealForInbound: h.ensureDealForInbound }))
vi.mock('@/lib/api/v1/contacts', () => ({ resolveAuditUserId: h.resolveAuditUserId }))
vi.mock('@/lib/prospecting/opt-out', () => ({
  optOutProspect: h.optOutProspect,
  tagContact: h.tagContact,
  PROSPECT_TAG: 'Prospección',
}))

import { PATCH } from './route'
import { POST as CALL } from './[id]/call/route'

let respond: Respond
let fake: ReturnType<typeof fakeDb>
const PROSPECT = {
  id: 'p1',
  account_id: 'acc-1',
  name: 'Clínica Sonrisa',
  phone_e164: '+5114455667',
  phone_normalized: '5114455667',
  phone_kind: 'landline',
  contact_id: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  respond = (c) => {
    if (c.table === 'prospects' && c.op === 'update') return { data: [{ id: 'p1' }] }
    if (c.table === 'prospects' && c.op === 'select') return { data: PROSPECT }
    return undefined
  }
  fake = fakeDb((c) => respond(c))
  h.db = fake.db
  h.resolveConversationByPhone.mockResolvedValue({ conversationId: 'conv-1', contactId: 'contact-1' })
  h.resolveAuditUserId.mockResolvedValue('owner-1')
})

const patch = (body: unknown) => PATCH(new Request('https://x.test', { method: 'PATCH', body: JSON.stringify(body) }))
const call = (body: unknown) =>
  CALL(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'p1' }) })

describe('PATCH /api/prospecting/prospects', () => {
  it('approves only rows that are new, discarded or failed, of this account', async () => {
    const res = await patch({ ids: ['p1', 'p2'], action: 'approve' })
    expect(res.status).toBe(200)
    const u = fake.find('prospects', 'update')[0]!
    // A failed send can be retried (e.g. after a paused template is fixed).
    expect(u.payload).toMatchObject({ status: 'approved', error: null })
    expect(u.filters).toContainEqual(['eq', 'account_id', 'acc-1'])
    expect(u.filters).toContainEqual(['in', 'id', ['p1', 'p2']])
    expect(u.filters).toContainEqual(['in', 'status', ['new', 'discarded', 'failed']])
  })

  it('moves only mobiles to WhatsApp', async () => {
    await patch({ ids: ['p1'], action: 'to_whatsapp' })
    const u = fake.find('prospects', 'update')[0]!
    expect(u.payload).toMatchObject({ route: 'whatsapp' })
    expect(u.filters).toContainEqual(['eq', 'phone_kind', 'mobile'])
  })

  it('moves to calls with a pending call', async () => {
    await patch({ ids: ['p1'], action: 'to_calls' })
    expect(fake.find('prospects', 'update')[0]!.payload).toMatchObject({ route: 'calls', call_status: 'pending' })
  })

  it('validates the request', async () => {
    expect((await patch({ ids: [], action: 'approve' })).status).toBe(400)
    expect((await patch({ ids: ['p1'], action: 'explode' })).status).toBe(400)
    expect((await patch({ ids: ['p1'], action: 'set_offer', offer: 'tv' })).status).toBe(400)
  })
})

describe('POST /api/prospecting/prospects/[id]/call', () => {
  it('"interesado" creates the contact, tags it and opens a deal', async () => {
    const res = await call({ outcome: 'interested', notes: 'Quiere demo el jueves' })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, contactId: 'contact-1' })
    expect(h.resolveConversationByPhone).toHaveBeenCalledWith(h.db, 'acc-1', '+5114455667', 'Clínica Sonrisa')
    expect(h.tagContact).toHaveBeenCalledWith(h.db, expect.objectContaining({ contactId: 'contact-1', tagName: 'Prospección' }))
    expect(h.ensureDealForInbound).toHaveBeenCalledWith(
      h.db,
      expect.objectContaining({ accountId: 'acc-1', contactId: 'contact-1', conversationId: 'conv-1', ownerUserId: 'owner-1' }),
    )
    expect(fake.find('prospects', 'update')[0]!.payload).toMatchObject({
      call_status: 'interested',
      call_notes: 'Quiere demo el jueves',
      called_by: 'user-1',
      status: 'interested',
      contact_id: 'contact-1',
    })
  })

  it('"no interesado" never contacts the business again', async () => {
    await call({ outcome: 'not_interested' })
    expect(h.optOutProspect).toHaveBeenCalledWith(
      h.db,
      expect.objectContaining({ accountId: 'acc-1', phoneNormalized: '5114455667', reason: 'call' }),
    )
    expect(fake.find('prospects', 'update')[0]!.payload).toMatchObject({ status: 'not_interested', call_status: 'not_interested' })
  })

  it('"volver a llamar" needs a date', async () => {
    expect((await call({ outcome: 'call_back' })).status).toBe(400)
    expect((await call({ outcome: 'call_back', callBackAt: '2026-12-04T15:00:00.000Z' })).status).toBe(200)
  })

  it('404 for a prospect of another account', async () => {
    respond = () => ({ data: null })
    expect((await call({ outcome: 'no_answer' })).status).toBe(404)
  })
})
