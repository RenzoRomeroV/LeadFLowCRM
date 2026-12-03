import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ runProspectingTick: vi.fn(), processPendingSearches: vi.fn() }))
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => ({}) }))
vi.mock('@/lib/prospecting/sender', () => ({ runProspectingTick: h.runProspectingTick }))
vi.mock('@/lib/prospecting/search-job', () => ({ processPendingSearches: h.processPendingSearches }))

import { GET } from './route'

const req = (secret?: string) =>
  new Request('https://x.test/api/prospecting/cron', { headers: secret ? { 'x-cron-secret': secret } : {} })

beforeEach(() => {
  h.runProspectingTick.mockReset()
  h.runProspectingTick.mockResolvedValue({ accounts: 1, sent: 1, paused: 0, skipped: 0 })
  h.processPendingSearches.mockReset()
  h.processPendingSearches.mockResolvedValue({ jobs: 2 })
  vi.stubEnv('GOOGLE_PLACES_API_KEY', 'k')
})

describe('GET /api/prospecting/cron', () => {
  it('is off without a configured secret', async () => {
    vi.stubEnv('AUTOMATION_CRON_SECRET', '')
    expect((await GET(req('x'))).status).toBe(503)
  })

  it('rejects a wrong secret', async () => {
    vi.stubEnv('AUTOMATION_CRON_SECRET', 'secret')
    expect((await GET(req('nope'))).status).toBe(401)
    expect(h.runProspectingTick).not.toHaveBeenCalled()
  })

  it('runs one send tick and keeps background searches moving', async () => {
    vi.stubEnv('AUTOMATION_CRON_SECRET', 'secret')
    const res = await GET(req('secret'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ accounts: 1, sent: 1, paused: 0, skipped: 0, searchJobs: 2 })
    expect(h.runProspectingTick).toHaveBeenCalledTimes(1)
    expect(h.processPendingSearches).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ apiKey: 'k', cap: 300 }))
  })

  it('skips searches (but still sends) when the Google key is not configured', async () => {
    vi.stubEnv('AUTOMATION_CRON_SECRET', 'secret')
    vi.stubEnv('GOOGLE_PLACES_API_KEY', '')
    expect(await (await GET(req('secret'))).json()).toMatchObject({ sent: 1, searchJobs: 0 })
    expect(h.processPendingSearches).not.toHaveBeenCalled()
  })
})
