import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb, type Respond } from '@/lib/prospecting/__fixtures__/fake-db'

const h = vi.hoisted(() => ({
  ctx: { accountId: 'acc-1', userId: 'user-1', role: 'admin', account: { id: 'acc-1', name: 'Solmit', leadsWebUserId: 'u-lw' as string | null } },
  db: null as unknown,
  processSearchJob: vi.fn(),
  after: [] as (() => Promise<unknown> | unknown)[],
}))

vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (cb: () => unknown) => h.after.push(cb),
}))
vi.mock('@/lib/auth/account', async (orig) => {
  const actual = await orig<typeof import('@/lib/auth/account')>()
  return { ...actual, requireRole: vi.fn(async () => h.ctx) }
})
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => h.db }))
vi.mock('@/lib/rate-limit', async (orig) => ({ ...(await orig<typeof import('@/lib/rate-limit')>()), checkRateLimit: () => ({ success: true }) }))
vi.mock('@/lib/prospecting/search-job', () => ({ processSearchJob: h.processSearchJob }))

import { POST } from './route'
import { GET } from './[id]/route'

const OLIVOS_ISIDRO_MIRAFLORES_COMAS = ['150117', '150131', '150122', '150110']
let pagesUsed: number
let respond: Respond
let fake: ReturnType<typeof fakeDb>

const request = (body: unknown) => new Request('https://x.test/api/prospecting/search', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.stubEnv('GOOGLE_PLACES_API_KEY', 'k')
  vi.stubEnv('PROSPECTING_MONTHLY_PAGE_CAP', '')
  h.ctx.account.leadsWebUserId = 'u-lw'
  h.after.length = 0
  h.processSearchJob.mockReset()
  h.processSearchJob.mockResolvedValue({ claimed: true, status: 'running', processed: 3 })
  pagesUsed = 10
  respond = (c) => {
    if (c.table === 'prospect_searches' && c.op === 'select' && c.single)
      return { data: { id: 'job-1', status: 'running', combos: [1, 2, 3], next_index: 1, found_count: 40, new_whatsapp: 25, new_calls: 9, existing_contacts: 2, opted_out: 0, duplicates: 4, pages_fetched: 2, error: null } }
    if (c.table === 'prospect_searches' && c.op === 'select') return { data: [{ pages_fetched: pagesUsed }] }
    if (c.table === 'prospect_searches' && c.op === 'insert') return { data: { id: 'job-1' } }
    return undefined
  }
  fake = fakeDb((c) => respond(c))
  h.db = fake.db
})

describe('POST /api/prospecting/search (rubros × distritos, en segundo plano)', () => {
  it('is only for the Solmit account, and needs the Google key', async () => {
    h.ctx.account.leadsWebUserId = null
    expect((await POST(request({ rubros: ['barberías'], ubigeos: ['150117'] }))).status).toBe(403)
    h.ctx.account.leadsWebUserId = 'u-lw'
    vi.stubEnv('GOOGLE_PLACES_API_KEY', '')
    expect((await POST(request({ rubros: ['barberías'], ubigeos: ['150117'] }))).status).toBe(501)
  })

  it('needs at least one rubro and one known district', async () => {
    expect((await POST(request({ rubros: [], ubigeos: ['150117'] }))).status).toBe(400)
    expect((await POST(request({ rubros: ['barberías'], ubigeos: ['999999'] }))).status).toBe(400)
  })

  it('refuses a search the monthly cap cannot cover even at one page per combination', async () => {
    pagesUsed = 295
    const res = await POST(request({ rubros: ['barberías', 'restaurantes'], ubigeos: OLIVOS_ISIDRO_MIRAFLORES_COMAS }))
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ error: 'monthly_cap', pagesUsed: 295, pagesCap: 300, needed: 8 })
    expect(fake.find('prospect_searches', 'insert')).toHaveLength(0)
  })

  it('creates the job with every rubro × district and starts it right away in the background', async () => {
    const res = await POST(request({ rubros: ['barberías', 'restaurantes'], ubigeos: OLIVOS_ISIDRO_MIRAFLORES_COMAS }))
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ searchId: 'job-1', combos: 8, estimate: { min: 8, max: 24 }, pagesUsed: 10, pagesCap: 300 })
    const job = fake.find('prospect_searches', 'insert')[0]!.payload as Record<string, unknown>
    expect(job).toMatchObject({ account_id: 'acc-1', status: 'queued', created_by: 'user-1', query: 'barberías, restaurantes', location: 'Los Olivos, San Isidro, Miraflores, Comas' })
    expect((job.combos as unknown[]).length).toBe(8)
    expect(h.after).toHaveLength(1)
    await h.after[0]!()
    expect(h.processSearchJob).toHaveBeenCalledWith(h.db, 'job-1', expect.objectContaining({ apiKey: 'k', cap: 300 }))
  })
})

describe('GET /api/prospecting/search/[id]', () => {
  it('reports the job progress of this account', async () => {
    const res = await GET(new Request('https://x.test'), { params: Promise.resolve({ id: 'job-1' }) })
    expect(await res.json()).toEqual({
      id: 'job-1',
      status: 'running',
      total: 3,
      done: 1,
      found: 40,
      whatsapp: 25,
      calls: 9,
      existingContacts: 2,
      optedOut: 0,
      duplicates: 4,
      pagesFetched: 2,
      error: null,
    })
    const q = fake.find('prospect_searches', 'select').find((c) => c.single)!
    expect(q.filters).toContainEqual(['eq', 'account_id', 'acc-1'])
  })
})
