import { describe, expect, it } from 'vitest'

import { getSessionTimeline, getVisitorsReport } from './visitors'

const NOW = new Date('2026-11-30T15:00:00Z')
const RANGE = { from: '2026-11-30', to: '2026-11-30', days: 1 }

type Op = [string, ...unknown[]]
type Resolver = (table: string, ops: Op[]) => { data: unknown; error: unknown; count?: number | null }

/** Chainable PostgREST stand-in: records every call, resolves through `resolve`. */
function fakeDb(resolve: Resolver, rpc: (fn: string, args: unknown) => { data: unknown; error: unknown }) {
  const log: { table: string; ops: Op[] }[] = []
  const db = {
    rpc: async (fn: string, args: unknown) => rpc(fn, args),
    from(table: string) {
      const entry = { table, ops: [] as Op[] }
      log.push(entry)
      const chain: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'is', 'gte', 'lt', 'order', 'range', 'limit']) {
        chain[m] = (...args: unknown[]) => {
          entry.ops.push([m, ...args])
          return chain
        }
      }
      chain.maybeSingle = async () => {
        const res = resolve(table, entry.ops)
        const data = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data
        return { ...res, data }
      }
      chain.then = (ok: (v: unknown) => void, fail: (e: unknown) => void) => {
        try {
          ok(resolve(table, entry.ops))
        } catch (e) {
          fail(e)
        }
      }
      return chain
    },
  }
  return { db: db as never, log }
}

const selectOf = (ops: Op[]) => String(ops.find((o) => o[0] === 'select')?.[1] ?? '')
const has = (ops: Op[], name: string) => ops.some((o) => o[0] === name)

const SESSION = {
  id: 's1',
  visitor_id: 'v1',
  started_at: '2026-11-30T14:50:00+00:00',
  last_seen_at: '2026-11-30T14:59:30+00:00',
  duration_s: 570,
  active_s: 400,
  ip: '181.65.1.200',
  city: 'Lima',
  region: 'Lima',
  country: 'PE',
  device: 'mobile',
  browser: 'Chrome',
  os: 'Android',
  referrer: null,
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  landing_path: '/',
  pages_count: 2,
  clicks_count: 1,
  chat_opened: true,
  lead_id: null,
}

function reportResolver(overrides: Partial<Record<string, unknown>> = {}): Resolver {
  return (table, ops) => {
    const sel = selectOf(ops)
    if (table === 'site_sessions') {
      if (sel === 'id') return { data: null, error: null, count: 3 }
      if (sel === 'visitor_id') return { data: [{ visitor_id: 'v2' }], error: null }
      if (sel.startsWith('id, visitor_id, started_at, chat_opened'))
        return {
          data: [
            { id: 's9', visitor_id: 'v2', started_at: '2026-11-30T13:00:00+00:00', chat_opened: true, city: 'Cusco', country: 'PE', device: 'desktop', browser: 'Edge', os: 'Windows' },
          ],
          error: null,
        }
      return { data: [SESSION], error: (overrides.listError as unknown) ?? null, count: 1 }
    }
    if (table === 'site_visitors') {
      if (sel === 'id, sessions_count, lead_id, name')
        return { data: [{ id: 'v1', sessions_count: 4, lead_id: 'l1', name: 'Juana' }], error: null }
      if (has(ops, 'gte')) return { data: [], error: null }
      return { data: [{ id: 'v2', sessions_count: 1, lead_id: null, last_seen_at: '2026-11-30T13:05:00+00:00' }], error: null }
    }
    if (table === 'landing_leads') return { data: [{ id: 'l1', name: 'Juana Pérez', contact_id: 'c1' }], error: null }
    if (table === 'site_events')
      return {
        data: [
          { id: 1, ts: '2026-11-30T14:50:00+00:00', type: 'page_view', path: '/', title: 'Inicio', link_text: null, link_section: null, link_url: null, link_type: null },
        ],
        error: null,
      }
    throw new Error(`unexpected ${table}`)
  }
}

const statsRpc = () => ({ data: { sessions: 10, visitors: 8, avg_duration_s: 95, chat_visitors: 2 }, error: null })

describe('getVisitorsReport', () => {
  it('assembles KPIs, the session page and the hot visitors', async () => {
    const { db, log } = fakeDb(reportResolver(), statsRpc)
    const report = await getVisitorsReport(db, { accountId: 'acct-1', range: RANGE, page: 1, now: NOW })

    expect(report.kpis).toEqual({ onlineNow: 3, visitors: 8, sessions: 10, avgDurationS: 95, chatRate: 0.25 })
    expect(report.sessions).toMatchObject({ page: 1, pageSize: 25, total: 1 })
    expect(report.sessions.rows[0]).toMatchObject({
      id: 's1',
      online: true,
      visitorSessions: 4,
      lead: { id: 'l1', name: 'Juana Pérez', contactId: 'c1' },
      origin: { kind: 'direct', label: null },
    })
    expect(report.hot).toEqual([
      expect.objectContaining({ visitorId: 'v2', chatOpened: true, lastSessionId: 's9', city: 'Cusco' }),
    ])

    // Every query is scoped to the account.
    for (const entry of log) {
      expect(entry.ops).toContainEqual(['eq', 'account_id', 'acct-1'])
    }
    // The list is newest first, one page of 25, inside the Lima day.
    const list = log.find((e) => e.table === 'site_sessions' && has(e.ops, 'range'))!
    expect(list.ops).toContainEqual(['order', 'started_at', { ascending: false }])
    expect(list.ops).toContainEqual(['range', 0, 24])
    expect(list.ops).toContainEqual(['gte', 'started_at', '2026-11-30T05:00:00.000Z'])
    expect(list.ops).toContainEqual(['lt', 'started_at', '2026-12-01T05:00:00.000Z'])
    // Online = activity in the last 2 minutes.
    const online = log.find((e) => e.table === 'site_sessions' && selectOf(e.ops) === 'id')!
    expect(online.ops).toContainEqual(['gte', 'last_seen_at', '2026-11-30T14:58:00.000Z'])
  })

  it('pages with an offset', async () => {
    const { db, log } = fakeDb(reportResolver(), statsRpc)
    await getVisitorsReport(db, { accountId: 'acct-1', range: RANGE, page: 3, now: NOW })
    const list = log.find((e) => e.table === 'site_sessions' && has(e.ops, 'range'))!
    expect(list.ops).toContainEqual(['range', 50, 74])
  })

  it('has a null bot rate without visitors', async () => {
    const { db } = fakeDb(reportResolver(), () => ({ data: { sessions: 0, visitors: 0, avg_duration_s: 0, chat_visitors: 0 }, error: null }))
    const report = await getVisitorsReport(db, { accountId: 'acct-1', range: RANGE, page: 1, now: NOW })
    expect(report.kpis.chatRate).toBeNull()
  })

  it('throws when a query fails (the route answers 500)', async () => {
    const { db } = fakeDb(reportResolver({ listError: { message: 'boom' } }), statsRpc)
    await expect(getVisitorsReport(db, { accountId: 'acct-1', range: RANGE, page: 1, now: NOW })).rejects.toThrow()
  })
})

describe('getSessionTimeline', () => {
  it('returns the session and its events in order', async () => {
    const { db, log } = fakeDb(reportResolver(), statsRpc)
    const timeline = await getSessionTimeline(db, { accountId: 'acct-1', sessionId: 's1', now: NOW })
    expect(timeline?.session).toMatchObject({ id: 's1', lead: { name: 'Juana Pérez' } })
    expect(timeline?.events).toEqual([expect.objectContaining({ id: 1, type: 'page_view', path: '/' })])
    expect(timeline?.truncated).toBe(false)
    const events = log.find((e) => e.table === 'site_events')!
    expect(events.ops).toContainEqual(['order', 'ts', { ascending: true }])
    expect(events.ops).toContainEqual(['eq', 'session_id', 's1'])
  })

  it('returns null for a session that is not this account’s', async () => {
    const { db } = fakeDb(() => ({ data: null, error: null }), statsRpc)
    expect(await getSessionTimeline(db, { accountId: 'acct-1', sessionId: 's1', now: NOW })).toBeNull()
  })
})
