import { describe, expect, it } from 'vitest'
import { summarizeResults } from './results'

const row = (status: string, route = 'whatsapp', sent = false, call_status: string | null = null) => ({
  status,
  route,
  call_status,
  sent_at: sent ? '2026-12-02T15:00:00Z' : null,
})

describe('summarizeResults', () => {
  it('counts the WhatsApp funnel and the call list', () => {
    const out = summarizeResults([
      row('new'),
      row('new'),
      row('approved'),
      row('queued'),
      row('sent', 'whatsapp', true),
      row('replied', 'whatsapp', true),
      row('interested', 'whatsapp', true),
      row('not_interested', 'whatsapp', true),
      row('failed', 'calls', false, 'pending'),
      row('opted_out'), // excluded at search time, never sent
      row('existing_contact'),
      row('new', 'calls', false, 'pending'),
      row('new', 'calls', false, 'no_answer'),
      row('interested', 'calls', false, 'interested'),
      row('new', 'calls', false, 'call_back'),
      row('not_interested', 'calls', false, 'not_interested'),
    ])
    expect(out).toEqual({
      sent: 4,
      replied: 3,
      interested: 2,
      notInterested: 2,
      failed: 1,
      pendingApproval: 2,
      approved: 2,
      calls: { pending: 2, noAnswer: 1, interested: 1, notInterested: 1, callBack: 1 },
    })
  })

  it('is all zeros for an empty list', () => {
    expect(summarizeResults([]).sent).toBe(0)
    expect(summarizeResults([]).calls.pending).toBe(0)
  })
})
