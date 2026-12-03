import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  state: {
    account: { id: 'acct-1', owner_user_id: 'owner-1' } as { id: string; owner_user_id: string } | null,
    accountErr: null as { message: string } | null,
    contacts: [] as { id: string; phone: string; phone_normalized: string; name: string; email: string | null }[],
    pipelines: [] as { id: string; name: string }[],
    stages: [] as { id: string; pipeline_id: string; name: string; position: number }[],
    deals: [] as { id: string; contact_id: string; pipeline_id: string }[],
    landingLeads: [] as Record<string, unknown>[],
    landingLeadUpdates: [] as Record<string, unknown>[],
    forceContactInsertError: null as { code: string; message: string } | null,
    forcePipelineInsertError: null as { code: string; message: string } | null,
    forceLandingLeadInsertError: null as { message: string } | null,
    landingLeadInsertErrorQueue: [] as { code: string; message: string }[],
    accountFilters: [] as unknown[][],
  },
  resolveImportTagIds: vi.fn(),
  assignImportedContactTags: vi.fn(),
  linkLeadToVisitor: vi.fn(),
}))

vi.mock('@/lib/site-tracking/link-lead', () => ({
  linkLeadToVisitor: h.linkLeadToVisitor,
}))

vi.mock('@/lib/contacts/resolve-import-tags', () => ({
  resolveImportTagIds: h.resolveImportTagIds,
  assignImportedContactTags: h.assignImportedContactTags,
}))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        const chain: Record<string, unknown> = {
          select: () => chain,
          not: (...args: unknown[]) => {
            h.state.accountFilters.push(args)
            return chain
          },
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => Promise.resolve({ data: h.state.account, error: h.state.accountErr }),
        }
        return chain
      }
      if (table === 'contacts') {
        const chain: Record<string, unknown> & { _inVals?: string[]; _insertPayload?: Record<string, unknown> } = {
          select: () => chain,
          eq: () => chain,
          in: (_col: string, vals: string[]) => {
            chain._inVals = vals
            return chain
          },
          insert: (payload: Record<string, unknown>) => {
            chain._insertPayload = payload
            return chain
          },
          single: () => {
            if (h.state.forceContactInsertError) {
              return Promise.resolve({ data: null, error: h.state.forceContactInsertError })
            }
            const payload = chain._insertPayload!
            const row = {
              id: `contact-${h.state.contacts.length + 1}`,
              phone: payload.phone as string,
              phone_normalized: payload.phone as string,
              name: payload.name as string,
              email: (payload.email as string | null) ?? null,
            }
            h.state.contacts.push(row)
            return Promise.resolve({ data: { id: row.id }, error: null })
          },
          then: (resolve: (v: { data: unknown; error: null }) => void) => {
            const vals = chain._inVals ?? []
            const matches = h.state.contacts.filter((c) => vals.includes(c.phone_normalized))
            resolve({ data: matches, error: null })
          },
        }
        return chain
      }
      if (table === 'pipelines') {
        const chain: Record<string, unknown> & {
          _insertPayload?: Record<string, unknown>
          _ilikeName?: string
        } = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          ilike: (_col: string, val: string) => {
            chain._ilikeName = val
            return chain
          },
          limit: () => chain,
          insert: (payload: Record<string, unknown>) => {
            chain._insertPayload = payload
            return chain
          },
          single: () => {
            if (h.state.forcePipelineInsertError) {
              return Promise.resolve({ data: null, error: h.state.forcePipelineInsertError })
            }
            const payload = chain._insertPayload!
            const row = { id: `pipeline-${h.state.pipelines.length + 1}`, name: payload.name as string }
            h.state.pipelines.push(row)
            return Promise.resolve({ data: row, error: null })
          },
          maybeSingle: () => {
            const match = h.state.pipelines.find(
              (p) => p.name.toLowerCase() === (chain._ilikeName ?? '').toLowerCase(),
            )
            return Promise.resolve({ data: match ?? null, error: null })
          },
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            resolve({ data: h.state.pipelines, error: null }),
        }
        return chain
      }
      if (table === 'pipeline_stages') {
        const chain: Record<string, unknown> & {
          _pipelineId?: string
          _resolved?: { data: unknown; error: null }
        } = {
          insert: (payload: { pipeline_id: string; name: string; position: number }[]) => {
            const rows = payload.map((s, i) => ({
              id: `stage-${h.state.stages.length + i + 1}`,
              pipeline_id: s.pipeline_id,
              name: s.name,
              position: s.position,
            }))
            h.state.stages.push(...rows)
            chain._resolved = { data: rows, error: null }
            return chain
          },
          select: () => chain,
          eq: (_col: string, val: string) => {
            chain._pipelineId = val
            return chain
          },
          order: () => chain,
          limit: () => chain,
          then: (resolve: (v: { data: unknown; error: null }) => void) => {
            if (chain._resolved) return resolve(chain._resolved)
            const rows = h.state.stages
              .filter((s) => s.pipeline_id === chain._pipelineId)
              .sort((a, b) => a.position - b.position)
            resolve({ data: rows, error: null })
          },
        }
        return chain
      }
      if (table === 'deals') {
        const chain: Record<string, unknown> & {
          _eq?: Record<string, string>
          _resolved?: { data: unknown; error: null }
        } = {
          select: () => chain,
          eq: (col: string, val: string) => {
            chain._eq = { ...chain._eq, [col]: val }
            return chain
          },
          limit: () => chain,
          maybeSingle: () => {
            const match = h.state.deals.find(
              (d) => d.contact_id === chain._eq?.contact_id && d.pipeline_id === chain._eq?.pipeline_id,
            )
            return Promise.resolve({ data: match ? { id: match.id } : null, error: null })
          },
          insert: (payload: { contact_id: string; pipeline_id: string }) => {
            h.state.deals.push({ id: `deal-${h.state.deals.length + 1}`, ...payload })
            chain._resolved = { data: null, error: null }
            return chain
          },
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            resolve(chain._resolved ?? { data: null, error: null }),
        }
        return chain
      }
      if (table === 'landing_leads') {
        const chain: Record<string, unknown> & {
          _insertPayload?: Record<string, unknown>
          _updatePayload?: Record<string, unknown>
          _resolved?: { data: unknown; error: null }
        } = {
          insert: (payload: Record<string, unknown>) => {
            chain._insertPayload = payload
            return chain
          },
          update: (payload: Record<string, unknown>) => {
            chain._updatePayload = payload
            return chain
          },
          select: () => chain,
          eq: () => {
            if (chain._updatePayload) {
              h.state.landingLeadUpdates.push(chain._updatePayload)
              chain._resolved = { data: null, error: null }
            }
            return chain
          },
          single: () => {
            if (h.state.forceLandingLeadInsertError) {
              return Promise.resolve({ data: null, error: h.state.forceLandingLeadInsertError })
            }
            const queued = h.state.landingLeadInsertErrorQueue.shift()
            if (queued) return Promise.resolve({ data: null, error: queued })
            const row = { id: `lead-${h.state.landingLeads.length + 1}`, ...chain._insertPayload! }
            h.state.landingLeads.push(row)
            return Promise.resolve({ data: { id: row.id }, error: null })
          },
          then: (resolve: (v: { data: unknown; error: null }) => void) =>
            resolve(chain._resolved ?? { data: null, error: null }),
        }
        return chain
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

let db = fakeDb()
vi.mock('../admin-client', () => ({ supabaseAdmin: () => db }))

vi.mock('@/lib/pipelines/default-stages', () => ({
  DEFAULT_PIPELINE_STAGES: [
    { nameKey: 'newLead', color: '#3b82f6', position: 0 },
    { nameKey: 'won', color: '#22c55e', position: 1 },
  ],
}))

import { POST, OPTIONS } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const ALLOWED_ORIGIN = 'https://koda.solmitservices.net'
const ORIGINAL_CORS = process.env.LEADS_WEB_CORS_ORIGINS

function postRequest(body: Record<string, unknown>, opts: { origin?: string | null; ip?: string } = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-forwarded-for': opts.ip ?? '203.0.113.1',
  }
  // `origin: null` = server-to-server call (no Origin header at all).
  if (opts.origin !== null) headers.origin = opts.origin ?? ALLOWED_ORIGIN
  return new Request('https://x.test/api/public/leads-web/capture', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

const VALID_BODY = {
  project: 'Koda',
  name: 'Juana Pérez',
  phone: '987654321',
  email: 'juana@example.com',
  transcript: [{ from: 'bot', text: 'Hola' }],
}

beforeEach(() => {
  process.env.LEADS_WEB_CORS_ORIGINS = ALLOWED_ORIGIN
  __resetRateLimitForTests()
  db = fakeDb()
  h.state.account = { id: 'acct-1', owner_user_id: 'owner-1' }
  h.state.accountErr = null
  h.state.contacts = []
  h.state.pipelines = []
  h.state.stages = []
  h.state.deals = []
  h.state.landingLeads = []
  h.state.landingLeadUpdates = []
  h.state.forceContactInsertError = null
  h.state.forcePipelineInsertError = null
  h.state.forceLandingLeadInsertError = null
  h.state.landingLeadInsertErrorQueue = []
  h.linkLeadToVisitor.mockReset()
  h.linkLeadToVisitor.mockResolvedValue(undefined)
  h.state.accountFilters = []
  h.resolveImportTagIds.mockImplementation(async (_db: unknown, { tagNames }: { tagNames: string[] }) => ({
    tagIdByKey: new Map(tagNames.map((n) => [n.toLowerCase(), `tag-${n.toLowerCase()}`])),
    skippedNames: [],
  }))
  h.assignImportedContactTags.mockResolvedValue(1)
})

afterEach(() => {
  if (ORIGINAL_CORS === undefined) delete process.env.LEADS_WEB_CORS_ORIGINS
  else process.env.LEADS_WEB_CORS_ORIGINS = ORIGINAL_CORS
})

describe('POST /api/public/leads-web/capture', () => {
  it('rejects a disallowed origin with no CORS headers and a 403', async () => {
    const res = await POST(postRequest(VALID_BODY, { origin: 'https://evil.example.com' }))
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(h.state.contacts).toHaveLength(0)
    expect(h.state.landingLeads).toHaveLength(0)
  })

  it('accepts an honeypot-filled (website) request with 200 ok:true but creates nothing', async () => {
    const res = await POST(postRequest({ ...VALID_BODY, website: 'http://spam.example.com' }))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ ok: true })
    expect(h.state.contacts).toHaveLength(0)
    expect(h.state.landingLeads).toHaveLength(0)
  })

  it('checks the honeypot only after required-field validation, so a minimal probe still gets a plain 400', async () => {
    const res = await POST(postRequest({ website: 'bot' }))
    expect(res.status).toBe(400)
  })

  it('creates a new contact, tag, pipeline+stages, and a deal in the first stage on first capture for a product', async () => {
    const res = await POST(postRequest(VALID_BODY))
    expect(res.status).toBe(200)

    expect(h.state.contacts).toHaveLength(1)
    expect(h.state.contacts[0].phone).toBe('51987654321')

    expect(h.state.landingLeads).toHaveLength(1)
    expect(h.state.landingLeadUpdates).toContainEqual({ contact_id: 'contact-1' })

    expect(h.resolveImportTagIds).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ tagNames: ['Koda'], canCreateTags: true }),
    )
    expect(h.assignImportedContactTags).toHaveBeenCalled()

    expect(h.state.pipelines).toHaveLength(1)
    expect(h.state.pipelines[0].name).toBe('Koda')
    expect(h.state.stages).toHaveLength(2)
    expect(h.state.deals).toHaveLength(1)
    expect(h.state.deals[0].pipeline_id).toBe(h.state.pipelines[0].id)
  })

  it('returns the old LeadFlow project-lead shape: lead_id and pipeline_matched', async () => {
    const res = await POST(postRequest(VALID_BODY))
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(typeof body.lead_id).toBe('string')
    expect(body.pipeline_matched).toBe(true)
  })

  it('accepts a server-to-server request with no Origin (the /web landing forwards its form) without CORS headers', async () => {
    const res = await POST(postRequest(VALID_BODY, { origin: null }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(h.state.landingLeads).toHaveLength(1)
  })

  it('files the lead under the account that has a Leads Web user, not merely the oldest account', async () => {
    await POST(postRequest(VALID_BODY))
    expect(h.state.accountFilters).toContainEqual(['leads_web_user_id', 'is', null])
  })

  it('reuses an existing contact (dedup by normalized phone) and does not duplicate the deal on a second capture for the same project', async () => {
    await POST(postRequest(VALID_BODY))
    await POST(postRequest(VALID_BODY))

    expect(h.state.contacts).toHaveLength(1)
    expect(h.state.pipelines).toHaveLength(1)
    expect(h.state.deals).toHaveLength(1)
    expect(h.state.landingLeads).toHaveLength(2)
  })

  it('re-resolves the winning pipeline instead of creating a duplicate when the unique-name index rejects a racing insert', async () => {
    h.state.forcePipelineInsertError = { code: '23505', message: 'duplicate key' }
    // Simulate: another request already created "Koda" between this
    // request's lookup and its own insert attempt.
    h.state.pipelines.push({ id: 'pipeline-winner', name: 'Koda' })

    const res = await POST(postRequest(VALID_BODY))
    expect(res.status).toBe(200)
    // No second pipeline created — still just the one that won the race.
    expect(h.state.pipelines).toHaveLength(1)
  })

  it('truncates fields over their length caps instead of storing unbounded strings', async () => {
    const hugeText = 'x'.repeat(10_000)
    await POST(
      postRequest({
        ...VALID_BODY,
        project: hugeText,
        name: hugeText,
        ai_problem: hugeText,
      }),
    )
    const stored = h.state.landingLeads[0]
    expect((stored.project as string).length).toBeLessThanOrEqual(100)
    expect((stored.name as string).length).toBeLessThanOrEqual(200)
    expect((stored.ai_problem as string).length).toBeLessThanOrEqual(4000)
  })

  it('caps the transcript at 100 sanitized items and drops malformed entries', async () => {
    const transcript = [
      ...Array.from({ length: 150 }, (_, i) => ({ from: 'bot', text: `msg ${i}` })),
      null,
      { from: 123, text: { nested: true } },
    ]
    await POST(postRequest({ ...VALID_BODY, transcript }))
    const stored = h.state.landingLeads[0].transcript as { from: string; text: string }[]
    expect(stored.length).toBeLessThanOrEqual(100)
    for (const m of stored) {
      expect(typeof m.from).toBe('string')
      expect(typeof m.text).toBe('string')
    }
  })

  it('returns 500 and never fakes success when the account lookup itself errors', async () => {
    h.state.accountErr = { message: 'db down' }
    const res = await POST(postRequest(VALID_BODY))
    expect(res.status).toBe(500)
    expect(h.state.landingLeads).toHaveLength(0)
  })

  it('returns 500 (not a fake 200) when the landing_leads insert itself fails', async () => {
    h.state.forceLandingLeadInsertError = { message: 'db down' }
    const res = await POST(postRequest(VALID_BODY))
    expect(res.status).toBe(500)
    expect(h.state.contacts).toHaveLength(0)
  })

  it('still saves the lead (and tag) with no deal when the pipeline auto-create itself fails for a non-race reason', async () => {
    h.state.forcePipelineInsertError = { code: 'other', message: 'boom' }

    const res = await POST(postRequest(VALID_BODY))
    expect(res.status).toBe(200)
    expect(h.state.contacts).toHaveLength(1)
    expect(h.state.deals).toHaveLength(0)
    expect(h.state.landingLeads).toHaveLength(1)
  })

  it('still saves the landing_leads row even when the phone cannot be normalized', async () => {
    const res = await POST(postRequest({ ...VALID_BODY, phone: 'abc' }))
    expect(res.status).toBe(200)
    expect(h.state.contacts).toHaveLength(0)
    expect(h.state.landingLeads).toHaveLength(1)
    expect(h.state.landingLeads[0].contact_id).toBeNull()
  })

  it('returns 400 for a missing name/phone/project', async () => {
    const res = await POST(postRequest({ ...VALID_BODY, name: '' }))
    expect(res.status).toBe(400)
    expect(h.state.landingLeads).toHaveLength(0)
  })

  it('rejects over the per-IP rate limit', async () => {
    for (let i = 0; i < 20; i++) {
      await POST(postRequest(VALID_BODY, { ip: '198.51.100.9' }))
    }
    const res = await POST(postRequest(VALID_BODY, { ip: '198.51.100.9' }))
    expect(res.status).toBe(429)
  })
})

describe('OPTIONS /api/public/leads-web/capture', () => {
  it('returns CORS headers for an allowed origin without touching the database', async () => {
    const res = await OPTIONS(
      new Request('https://x.test/api/public/leads-web/capture', {
        method: 'OPTIONS',
        headers: { origin: ALLOWED_ORIGIN },
      }),
    )
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ALLOWED_ORIGIN)
    expect(h.state.landingLeads).toHaveLength(0)
  })

  it('returns 403 with no CORS headers for a disallowed origin', async () => {
    const res = await OPTIONS(
      new Request('https://x.test/api/public/leads-web/capture', {
        method: 'OPTIONS',
        headers: { origin: 'https://evil.example.com' },
      }),
    )
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})

describe('POST /api/public/leads-web/capture — site visitor link (Tracking Solmit etapa 2)', () => {
  const VID = '6f1c2a4e-8b3d-4c5e-9f60-7a8b9c0d1e2f'
  const SID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'

  it('stores visitor_id/session_id on the lead and links the visitor and session', async () => {
    const res = await POST(postRequest({ ...VALID_BODY, visitor_id: VID.toUpperCase(), session_id: SID }))
    expect(res.status).toBe(200)
    expect(h.state.landingLeads[0]).toMatchObject({ visitor_id: VID, session_id: SID })
    expect(h.linkLeadToVisitor).toHaveBeenCalledWith(db, {
      accountId: 'acct-1',
      leadId: 'lead-1',
      visitorId: VID,
      sessionId: SID,
      name: 'Juana Pérez',
    })
  })

  it('ignores malformed ids and does not link', async () => {
    const res = await POST(postRequest({ ...VALID_BODY, visitor_id: 'abc', session_id: 42 }))
    expect(res.status).toBe(200)
    expect(h.state.landingLeads[0]).not.toHaveProperty('visitor_id')
    expect(h.state.landingLeads[0]).not.toHaveProperty('session_id')
    expect(h.linkLeadToVisitor).not.toHaveBeenCalled()
  })

  it('keeps the old payload shape working (no tracking ids, no link)', async () => {
    await POST(postRequest(VALID_BODY))
    expect(h.state.landingLeads[0]).not.toHaveProperty('visitor_id')
    expect(h.linkLeadToVisitor).not.toHaveBeenCalled()
  })

  it('links the visitor even without a session id', async () => {
    await POST(postRequest({ ...VALID_BODY, visitor_id: VID }))
    expect(h.linkLeadToVisitor).toHaveBeenCalledWith(db, expect.objectContaining({ visitorId: VID, sessionId: null }))
  })

  it('still saves the lead when the tracking columns do not exist yet', async () => {
    h.state.landingLeadInsertErrorQueue = [{ code: 'PGRST204', message: "Could not find the 'visitor_id' column" }]
    const res = await POST(postRequest({ ...VALID_BODY, visitor_id: VID, session_id: SID }))
    expect(res.status).toBe(200)
    expect(h.state.landingLeads).toHaveLength(1)
    expect(h.state.landingLeads[0]).not.toHaveProperty('visitor_id')
  })

  it('does not retry other insert errors', async () => {
    h.state.landingLeadInsertErrorQueue = [{ code: '23505', message: 'dup' }]
    const res = await POST(postRequest({ ...VALID_BODY, visitor_id: VID }))
    expect(res.status).toBe(500)
    expect(h.state.landingLeads).toHaveLength(0)
  })
})
