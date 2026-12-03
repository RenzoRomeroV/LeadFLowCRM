import { describe, expect, it } from 'vitest'

import { linkLeadToVisitor } from './link-lead'

const VID = '6f1c2a4e-8b3d-4c5e-9f60-7a8b9c0d1e2f'
const SID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'

function fakeDb(fail: string | null = null) {
  const updates: { table: string; payload: Record<string, unknown>; filters: [string, unknown][] }[] = []
  const db = {
    from(table: string) {
      if (fail === 'throw') throw new Error('db down')
      const entry = { table, payload: {} as Record<string, unknown>, filters: [] as [string, unknown][] }
      const chain = {
        update(payload: Record<string, unknown>) {
          entry.payload = payload
          updates.push(entry)
          return chain
        },
        eq(col: string, val: unknown) {
          entry.filters.push([col, val])
          return chain
        },
        then(resolve: (v: { error: unknown }) => void) {
          resolve({ error: fail === table ? { message: 'nope' } : null })
        },
      }
      return chain
    },
  }
  return { db: db as never, updates }
}

describe('linkLeadToVisitor', () => {
  it('marks the visitor with the lead and name, and the session with the lead', async () => {
    const { db, updates } = fakeDb()
    await linkLeadToVisitor(db, { accountId: 'acct-1', leadId: 'lead-1', visitorId: VID, sessionId: SID, name: 'Juana' })
    expect(updates).toEqual([
      {
        table: 'site_visitors',
        payload: { lead_id: 'lead-1', name: 'Juana' },
        filters: [
          ['id', VID],
          ['account_id', 'acct-1'],
        ],
      },
      {
        table: 'site_sessions',
        payload: { lead_id: 'lead-1' },
        filters: [
          ['id', SID],
          ['visitor_id', VID],
          ['account_id', 'acct-1'],
        ],
      },
    ])
  })

  it('skips the session when there is none', async () => {
    const { db, updates } = fakeDb()
    await linkLeadToVisitor(db, { accountId: 'acct-1', leadId: 'lead-1', visitorId: VID, sessionId: null, name: 'Juana' })
    expect(updates.map((u) => u.table)).toEqual(['site_visitors'])
  })

  it('never throws', async () => {
    await expect(
      linkLeadToVisitor(fakeDb('throw').db, { accountId: 'a', leadId: 'l', visitorId: VID, sessionId: SID, name: 'x' }),
    ).resolves.toBeUndefined()
    await expect(
      linkLeadToVisitor(fakeDb('site_visitors').db, { accountId: 'a', leadId: 'l', visitorId: VID, sessionId: SID, name: 'x' }),
    ).resolves.toBeUndefined()
  })
})
