import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb, type FakeCall, type Respond } from './__fixtures__/fake-db'

const h = vi.hoisted(() => ({ searchPlaces: vi.fn() }))
vi.mock('./places', async (orig) => ({ ...(await orig<typeof import('./places')>()), searchPlaces: h.searchPlaces }))

import { PlacesError } from './places'
import { importPlaces, processPendingSearches, processSearchJob } from './search-job'

const COMBO_OLIVOS = { rubro: 'barberías', ubigeo: '150117', district: 'Los Olivos', province: 'Lima', department: 'Lima' }
const COMBO_ISIDRO = { rubro: 'barberías', ubigeo: '150131', district: 'San Isidro', province: 'Lima', department: 'Lima' }

const place = (id: string, intl: string, extra: Record<string, unknown> = {}) => ({
  id,
  displayName: { text: `Negocio ${id}` },
  internationalPhoneNumber: intl,
  rating: 4.8,
  userRatingCount: 120,
  businessStatus: 'OPERATIONAL',
  location: { latitude: -11.99, longitude: -77.07 },
  ...extra,
})

let job: Record<string, unknown> | null
let pagesUsed: number
let respond: Respond
let fake: ReturnType<typeof fakeDb>
const updatesOf = (table: string) => fake.find(table, 'update').map((c) => c.payload as Record<string, unknown>)
const isClaim = (c: FakeCall) => c.table === 'prospect_searches' && c.op === 'update' && c.filters.some(([k]) => k === 'or')

beforeEach(() => {
  h.searchPlaces.mockReset()
  job = {
    id: 'job-1',
    account_id: 'acc-1',
    status: 'queued',
    combos: [COMBO_OLIVOS, COMBO_ISIDRO],
    next_index: 0,
    pages_fetched: 0,
    found_count: 0,
    new_whatsapp: 0,
    new_calls: 0,
    existing_contacts: 0,
    opted_out: 0,
    duplicates: 0,
  }
  pagesUsed = 10
  respond = (c) => {
    if (isClaim(c)) return { data: job ? [job] : [] }
    if (c.table === 'prospect_searches' && c.op === 'select') return { data: [{ pages_fetched: pagesUsed }] }
    if (c.table === 'prospects' && c.op === 'select') return { data: [] }
    return undefined
  }
  fake = fakeDb((c) => respond(c))
})

const run = (opts: Partial<{ cap: number; budgetMs: number }> = {}) =>
  processSearchJob(fake.db as never, 'job-1', { apiKey: 'k', cap: opts.cap ?? 300, budgetMs: opts.budgetMs ?? 60_000, now: new Date('2026-12-03T15:00:00Z') })

describe('importPlaces', () => {
  it('stores each business once with its rubro, district and location', async () => {
    respond = (c) => {
      if (c.table === 'prospects' && c.op === 'select' && c.columns === 'place_id') return { data: [{ place_id: 'dup' }] }
      if (c.table === 'contacts') return { data: [{ phone_normalized: '51911111111' }] }
      if (c.table === 'prospect_opt_outs') return { data: [{ phone_normalized: '51922222222' }] }
      return { data: [] }
    }
    fake = fakeDb((c) => respond(c))
    const counts = await importPlaces(fake.db as never, {
      accountId: 'acc-1',
      searchId: 'job-1',
      combo: COMBO_OLIVOS,
      places: [
        place('m1', '+51 933 333 333'),
        place('l1', '+51 1 4455667'),
        place('c1', '+51 911 111 111'),
        place('o1', '+51 922 222 222'),
        place('dup', '+51 944 444 444'),
        place('x1', '+51 955 555 555', { businessStatus: 'CLOSED_PERMANENTLY' }),
      ] as never,
    })
    expect(counts).toEqual({ found: 5, inserted: 4, whatsapp: 1, calls: 1, existingContacts: 1, optedOut: 1, duplicates: 1 })
    const up = fake.find('prospects', 'upsert')[0]!
    const rows = up.payload as Record<string, unknown>[]
    expect(rows.find((r) => r.place_id === 'm1')).toMatchObject({
      account_id: 'acc-1',
      search_id: 'job-1',
      rubro: 'barberías',
      ubigeo: '150117',
      district: 'Los Olivos',
      lat: -11.99,
      lng: -77.07,
      status: 'new',
    })
  })

  it('files a business under the district of its address, not the one searched', async () => {
    await importPlaces(fake.db as never, {
      accountId: 'acc-1',
      searchId: 'job-1',
      combo: COMBO_OLIVOS,
      places: [
        place('smp', '+51 933 333 333', { formattedAddress: 'Platinos Mz G Lt. 1, San Martín de Porres 15109' }),
        place('lima', '+51 944 444 444', { formattedAddress: 'Av. Perú 100, Lima 15001' }),
      ] as never,
    })
    const rows = fake.find('prospects', 'upsert')[0]!.payload as Record<string, unknown>[]
    expect(rows.find((r) => r.place_id === 'smp')).toMatchObject({ ubigeo: '150135', district: 'San Martin de Porres' })
    // "Lima" alone is ambiguous: keep the searched district.
    expect(rows.find((r) => r.place_id === 'lima')).toMatchObject({ ubigeo: '150117', district: 'Los Olivos' })
  })

  // Google sometimes returns a business far away (a Lima search gave one in
  // Catacaos, Piura): keep it off the lists and the map. Callao counts as Lima.
  it('discards a business outside the searched department, but not Callao for Lima', async () => {
    await importPlaces(fake.db as never, {
      accountId: 'acc-1',
      searchId: 'job-1',
      combo: COMBO_OLIVOS,
      places: [
        place('piura', '+51 955 555 555', { formattedAddress: 'Jr. Mariano Diaz 238, Catacaos 20006' }),
        place('callao', '+51 966 666 666', { formattedAddress: 'Av. los Dominicos 490, Callao 07036' }),
      ] as never,
    })
    const rows = fake.find('prospects', 'upsert')[0]!.payload as Record<string, unknown>[]
    expect(rows.find((r) => r.place_id === 'piura')).toMatchObject({ status: 'discarded', error: 'out_of_area', call_status: null })
    expect(rows.find((r) => r.place_id === 'callao')).toMatchObject({ status: 'new', district: 'Callao' })
  })

  it('keeps a business with no phone out of the call list', async () => {
    const counts = await importPlaces(fake.db as never, {
      accountId: 'acc-1',
      searchId: 'job-1',
      combo: COMBO_OLIVOS,
      places: [{ ...place('np', ''), internationalPhoneNumber: undefined }] as never,
    })
    const rows = fake.find('prospects', 'upsert')[0]!.payload as Record<string, unknown>[]
    expect(rows[0]).toMatchObject({ place_id: 'np', status: 'discarded', error: 'no_phone', call_status: null })
    expect(counts.calls).toBe(0)
  })

  // Two processors racing on one job must not fail on the unique place.
  it('upserts ignoring duplicates (place already stored by a concurrent run)', async () => {
    await importPlaces(fake.db as never, { accountId: 'acc-1', searchId: 'job-1', combo: COMBO_OLIVOS, places: [place('m1', '+51 933 333 333')] as never })
    expect(fake.find('prospects', 'upsert')).toHaveLength(1)
  })
})

describe('processSearchJob', () => {
  it('runs every combination in order and finishes the job with totals', async () => {
    h.searchPlaces
      .mockResolvedValueOnce({ places: [place('a', '+51 933 333 333')], pagesFetched: 2 })
      .mockResolvedValueOnce({ places: [place('b', '+51 1 4455667')], pagesFetched: 1 })
    const out = await run()
    expect(out).toEqual({ claimed: true, status: 'done', processed: 2 })
    expect(h.searchPlaces.mock.calls.map((c) => c[0].textQuery)).toEqual([
      'barberías en Los Olivos, Lima, Perú',
      'barberías en San Isidro, Lima, Perú',
    ])
    expect(h.searchPlaces.mock.calls[0]![0]).toMatchObject({ apiKey: 'k', maxPages: 3 })
    const updates = updatesOf('prospect_searches')
    expect(updates).toContainEqual(expect.objectContaining({ next_index: 1, pages_fetched: 2, found_count: 1, new_whatsapp: 1 }))
    expect(updates.at(-1)).toMatchObject({ status: 'done', locked_until: null, next_index: 2, pages_fetched: 3, new_calls: 1 })
  })

  it('does nothing when another run holds the job', async () => {
    job = null
    expect(await run()).toEqual({ claimed: false, status: null, processed: 0 })
    expect(h.searchPlaces).not.toHaveBeenCalled()
  })

  it('stops at the monthly cap without calling Google, as "capped"', async () => {
    pagesUsed = 300
    expect(await run({ cap: 300 })).toEqual({ claimed: true, status: 'capped', processed: 0 })
    expect(h.searchPlaces).not.toHaveBeenCalled()
    expect(updatesOf('prospect_searches').at(-1)).toMatchObject({ status: 'capped', locked_until: null })
  })

  it('never asks Google for more pages than the cap has left', async () => {
    pagesUsed = 299
    h.searchPlaces.mockResolvedValue({ places: [], pagesFetched: 1 })
    await run({ cap: 300 })
    expect(h.searchPlaces.mock.calls[0]![0]).toMatchObject({ maxPages: 1 })
  })

  it('resumes from where it left off and yields when out of time', async () => {
    job = { ...job!, status: 'running', next_index: 1 }
    h.searchPlaces.mockResolvedValue({ places: [], pagesFetched: 1 })
    expect(await run({ budgetMs: 0 })).toEqual({ claimed: true, status: 'running', processed: 0 })
    expect(h.searchPlaces).not.toHaveBeenCalled()
    expect(updatesOf('prospect_searches').at(-1)).toMatchObject({ locked_until: null })
    await run()
    expect(h.searchPlaces.mock.calls.map((c) => c[0].textQuery)).toEqual(['barberías en San Isidro, Lima, Perú'])
  })

  it('a rejected key fails the job; a temporary Google error is retried on the next run', async () => {
    h.searchPlaces.mockRejectedValueOnce(new PlacesError(503, 'Backend error'))
    expect(await run()).toMatchObject({ status: 'running', processed: 0 })
    h.searchPlaces.mockRejectedValueOnce(new PlacesError(403, 'API key not valid'))
    expect(await run()).toMatchObject({ status: 'failed' })
    expect(updatesOf('prospect_searches').at(-1)).toMatchObject({ status: 'failed', error: 'API key not valid' })
  })
})

describe('processPendingSearches', () => {
  it('works through queued/running jobs, oldest first', async () => {
    respond = (c) => {
      if (c.table === 'prospect_searches' && c.op === 'select' && c.filters.some(([k, col]) => k === 'in' && col === 'status'))
        return { data: [{ id: 'job-1' }] }
      if (isClaim(c)) return { data: [] }
      return undefined
    }
    fake = fakeDb((c) => respond(c))
    const out = await processPendingSearches(fake.db as never, { apiKey: 'k', cap: 300, budgetMs: 10_000, now: new Date() })
    expect(out).toEqual({ jobs: 1 })
    const list = fake.find('prospect_searches', 'select')[0]!
    expect(list.filters).toContainEqual(['in', 'status', ['queued', 'running']])
  })
})
