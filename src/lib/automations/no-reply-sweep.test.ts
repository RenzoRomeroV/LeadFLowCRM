import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ runAutomationOnce: vi.fn() }))
vi.mock('./engine', () => ({ runAutomationOnce: h.runAutomationOnce }))

import { sweepNoReplyTimeouts } from './no-reply-sweep'

type Row = Record<string, unknown>

/** Tiny in-memory PostgREST fake: applies eq/gt/lte/in/order/limit on rows. */
function makeDb(tables: Record<string, Row[]>, opts: { loseClaim?: boolean } = {}) {
  const claims: Row[] = []
  const db = {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = []
      let orderBy: { col: string; asc: boolean } | null = null
      let max = Infinity
      let upserted: Row | null = null
      const run = () => {
        if (upserted) {
          const exists = (tables[table] ?? []).some(
            (r) =>
              r.automation_id === upserted!.automation_id &&
              r.conversation_id === upserted!.conversation_id &&
              r.anchor_at === upserted!.anchor_at,
          )
          if (exists || opts.loseClaim) return { data: [], error: null }
          ;(tables[table] ??= []).push(upserted)
          claims.push(upserted)
          return { data: [upserted], error: null }
        }
        let rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)))
        if (orderBy) {
          const { col, asc } = orderBy
          rows = [...rows].sort((a, b) =>
            String(a[col]) < String(b[col]) ? (asc ? -1 : 1) : asc ? 1 : -1,
          )
        }
        return { data: rows.slice(0, max), error: null }
      }
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), chain),
        gt: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) > v), chain),
        lte: (c: string, v: string) => (filters.push((r) => r[c] != null && String(r[c]) <= v), chain),
        in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), chain),
        order: (col: string, o?: { ascending?: boolean }) => (
          (orderBy = { col, asc: o?.ascending !== false }), chain
        ),
        limit: (n: number) => ((max = n), chain),
        upsert: (row: Row) => ((upserted = row), chain),
        then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
      }
      return chain
    },
  }
  return { db: db as never, claims }
}

const NOW = new Date('2026-11-30T15:00:00.000Z')
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()

function automation(over: Row = {}): Row {
  return {
    id: 'a1',
    account_id: 'acc1',
    user_id: 'u1',
    is_active: true,
    trigger_type: 'no_reply_timeout',
    trigger_config: { hours: 3 },
    ...over,
  }
}
function conv(over: Row = {}): Row {
  return {
    id: 'c1',
    account_id: 'acc1',
    contact_id: 'ct1',
    status: 'open',
    last_reply_at: ago(4),
    last_inbound_at: ago(5),
    ...over,
  }
}
function msg(over: Row = {}): Row {
  return {
    id: 'm1',
    conversation_id: 'c1',
    sender_type: 'agent',
    ai_generated: false,
    status: 'sent',
    created_at: ago(4),
    ...over,
  }
}

beforeEach(() => {
  h.runAutomationOnce.mockReset().mockResolvedValue(undefined)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('sweepNoReplyTimeouts', () => {
  it('fires once for a conversation silent past N hours, with the anchor', async () => {
    const { db, claims } = makeDb({
      automations: [automation()],
      conversations: [conv()],
      messages: [msg()],
    })
    const r = await sweepNoReplyTimeouts(db, NOW)
    expect(r).toEqual({ rules: 1, due: 1, fired: 1 })
    expect(claims[0]).toMatchObject({ automation_id: 'a1', conversation_id: 'c1', anchor_at: ago(4) })
    expect(h.runAutomationOnce).toHaveBeenCalledTimes(1)
    expect(h.runAutomationOnce.mock.calls[0][1]).toMatchObject({
      accountId: 'acc1',
      triggerType: 'no_reply_timeout',
      contactId: 'ct1',
      context: { conversation_id: 'c1' },
    })
  })

  it('does not fire again for the same anchor on the next sweep', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv()],
      messages: [msg()],
    })
    await sweepNoReplyTimeouts(db, NOW)
    const r = await sweepNoReplyTimeouts(db, new Date(NOW.getTime() + 60_000))
    expect(r.fired).toBe(0)
    expect(h.runAutomationOnce).toHaveBeenCalledTimes(1)
  })

  it('fires again when the customer replies and goes silent (new anchor)', async () => {
    const tables = {
      automations: [automation()],
      conversations: [conv()],
      messages: [msg()],
    }
    const { db } = makeDb(tables)
    await sweepNoReplyTimeouts(db, NOW)
    tables.conversations[0] = conv({ last_inbound_at: ago(3.5), last_reply_at: ago(3.2) })
    tables.messages.push(msg({ id: 'm2', created_at: ago(3.2) }))
    const r = await sweepNoReplyTimeouts(db, NOW)
    expect(r.fired).toBe(1)
    expect(h.runAutomationOnce).toHaveBeenCalledTimes(2)
  })

  it('skips when the customer wrote last', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv({ last_inbound_at: ago(3.5) })],
      messages: [msg(), msg({ id: 'm2', sender_type: 'customer', created_at: ago(3.5) })],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(0)
  })

  it('skips when the last message is a failed business message', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv()],
      messages: [msg({ status: 'failed' })],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(0)
  })

  it('counts bot / ai-generated messages as the business', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv()],
      messages: [msg({ sender_type: 'bot', ai_generated: true })],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(1)
  })

  it('skips before N hours', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv({ last_reply_at: ago(2.9) })],
      messages: [msg({ created_at: ago(2.9) })],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(0)
  })

  it('fires exactly at N hours', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv({ last_reply_at: ago(3) })],
      messages: [msg({ created_at: ago(3) })],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(1)
  })

  it('skips at or after 24h (window closed)', async () => {
    for (const hrs of [24, 30]) {
      const { db } = makeDb({
        automations: [automation()],
        conversations: [conv({ last_reply_at: ago(hrs) })],
        messages: [msg({ created_at: ago(hrs) })],
      })
      expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(0)
    }
  })

  it('skips closed conversations', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv({ status: 'closed' })],
      messages: [msg()],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(0)
  })

  it('does not run when the claim is lost to a concurrent sweep', async () => {
    const { db } = makeDb(
      { automations: [automation()], conversations: [conv()], messages: [msg()] },
      { loseClaim: true },
    )
    const r = await sweepNoReplyTimeouts(db, NOW)
    expect(r).toEqual({ rules: 1, due: 1, fired: 0 })
    expect(h.runAutomationOnce).not.toHaveBeenCalled()
  })

  it('ignores disabled automations and other trigger types', async () => {
    const { db } = makeDb({
      automations: [
        automation({ is_active: false }),
        automation({ id: 'a2', trigger_type: 'tag_added' }),
      ],
      conversations: [conv()],
      messages: [msg()],
    })
    expect(await sweepNoReplyTimeouts(db, NOW)).toEqual({ rules: 0, due: 0, fired: 0 })
  })

  it('scopes conversations to the automation account', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv({ account_id: 'other' })],
      messages: [msg()],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(0)
  })

  it('skips rules with an invalid hours config', async () => {
    const { db } = makeDb({
      automations: [automation({ trigger_config: { hours: 30 } })],
      conversations: [conv()],
      messages: [msg()],
    })
    expect(await sweepNoReplyTimeouts(db, NOW)).toEqual({ rules: 0, due: 0, fired: 0 })
  })

  it('never throws, even if the db blows up', async () => {
    const db = {
      from: () => {
        throw new Error('boom')
      },
    } as never
    await expect(sweepNoReplyTimeouts(db, NOW)).resolves.toEqual({ rules: 0, due: 0, fired: 0 })
  })

  it('keeps going when one run throws', async () => {
    h.runAutomationOnce.mockRejectedValueOnce(new Error('x'))
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv(), conv({ id: 'c2', contact_id: 'ct2' })],
      messages: [msg(), msg({ id: 'm9', conversation_id: 'c2' })],
    })
    const r = await sweepNoReplyTimeouts(db, NOW)
    expect(r.due).toBe(2)
    expect(h.runAutomationOnce).toHaveBeenCalledTimes(2)
  })
})

describe('once per silence', () => {
  it('does not re-fire on its own follow-up message N hours later', async () => {
    const tables = {
      automations: [automation()],
      conversations: [conv({ last_inbound_at: ago(8), last_reply_at: ago(4) })],
      messages: [msg({ created_at: ago(4) })],
    }
    const { db } = makeDb(tables)
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(1)
    // The follow-up (bot, not ai_generated) is now the latest message and
    // last_reply_at has not moved; 3 more hours pass.
    const later = new Date(NOW.getTime() + 3 * 3_600_000)
    tables.messages.push(
      msg({ id: 'm2', sender_type: 'bot', created_at: NOW.toISOString() }),
    )
    expect((await sweepNoReplyTimeouts(db, later)).fired).toBe(0)
    expect(h.runAutomationOnce).toHaveBeenCalledTimes(1)
  })

  it('re-arms when the customer writes again after the run', async () => {
    const tables = {
      automations: [automation()],
      conversations: [conv({ last_inbound_at: ago(8), last_reply_at: ago(4) })],
      messages: [msg({ created_at: ago(4) })],
    }
    const { db } = makeDb(tables)
    await sweepNoReplyTimeouts(db, NOW)
    tables.conversations[0] = conv({ last_inbound_at: ago(3.5), last_reply_at: ago(3.2) })
    tables.messages.push(msg({ id: 'm2', created_at: ago(3.2) }))
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(1)
  })

  it('does not fire when last_inbound_at is null and a run already exists', async () => {
    const { db } = makeDb({
      automations: [automation()],
      conversations: [conv({ last_inbound_at: null })],
      messages: [msg({ created_at: ago(3.5) })],
      automation_timeout_runs: [
        { automation_id: 'a1', conversation_id: 'c1', anchor_at: ago(7) },
      ],
    })
    expect((await sweepNoReplyTimeouts(db, NOW)).fired).toBe(0)
  })
})
