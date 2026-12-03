import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  loadPaymentSettingsRaw: vi.fn(),
  resolveApprovers: vi.fn(),
  notifyPaymentReview: vi.fn(),
  s: {
    due: [] as Record<string, unknown>[],
    claimRows: [{ id: 'p1' }] as { id: string }[],
    updates: [] as Record<string, unknown>[],
    ors: [] as string[],
    eqs: [] as unknown[][],
  },
}))

vi.mock('./config', () => ({
  loadPaymentSettingsRaw: h.loadPaymentSettingsRaw,
  resolveApprovers: h.resolveApprovers,
}))
vi.mock('./notify', () => ({ notifyPaymentReview: h.notifyPaymentReview }))

import { sweepPayments } from './sweep'

function makeDb() {
  return {
    from: (table: string) => {
      let op = 'select'
      const chain: Record<string, unknown> = {}
      chain.eq = (...a: unknown[]) => {
        h.s.eqs.push(a)
        return chain
      }
      chain.or = (f: string) => {
        h.s.ors.push(f)
        return chain
      }
      chain.in = () => chain
      chain.not = () => chain
      chain.lte = () => chain
      chain.select = () => chain
      chain.limit = () => Promise.resolve({ data: h.s.due, error: null })
      chain.update = (row: Record<string, unknown>) => {
        op = 'update'
        h.s.updates.push(row)
        return chain
      }
      chain.maybeSingle = () => Promise.resolve({ data: { name: 'Ana', phone: '51999' }, error: null })
      chain.then = (res: (v: unknown) => unknown) =>
        Promise.resolve(
          table === 'profiles'
            ? { data: [{ user_id: 'u-admin' }], error: null }
            : { data: op === 'update' ? h.s.claimRows : null, error: null },
        ).then(res)
      return chain
    },
  } as never
}

const NOW = new Date('2026-11-29T12:00:00Z')
const due = (extra: Record<string, unknown>) => ({
  id: 'p1',
  account_id: 'acc',
  conversation_id: 'conv',
  contact_id: 'ct',
  status: 'in_review',
  next_check_at: '2026-11-29T11:59:00Z',
  retry_count: 0,
  escalated_at: null,
  ...extra,
})

beforeEach(() => {
  vi.clearAllMocks()
  h.s.updates = []
  h.s.ors = []
  h.s.eqs = []
  h.s.claimRows = [{ id: 'p1' }]
  h.loadPaymentSettingsRaw.mockResolvedValue({ approver_user_ids: ['u-appr'], backup_user_id: 'u-backup' })
  h.resolveApprovers.mockResolvedValue(['u-appr'])
})

describe('sweepPayments', () => {
  it('re-asks approvers after the retry wait', async () => {
    h.s.due = [due({ retry_count: 1 })]
    expect(await sweepPayments(makeDb(), NOW)).toEqual({ rechecked: 1, escalated: 0, cancelled: 1 })
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recipients: ['u-appr'], title: expect.stringContaining('¿Ya llegó el pago de Ana?') }),
    )
    expect(h.s.updates).toContainEqual({ next_check_at: null })
  })

  it('escalates to the backup when nobody answered', async () => {
    h.s.due = [due({})]
    expect(await sweepPayments(makeDb(), NOW)).toEqual({ rechecked: 0, escalated: 1, cancelled: 1 })
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        recipients: ['u-backup'],
        title: expect.stringContaining('Nadie respondió la revisión del pago de Ana'),
      }),
    )
    expect(h.s.updates).toContainEqual({ next_check_at: null, escalated_at: NOW.toISOString() })
  })

  it('escalates to admins when there is no backup', async () => {
    h.loadPaymentSettingsRaw.mockResolvedValue({ approver_user_ids: [], backup_user_id: null })
    h.s.due = [due({})]
    await sweepPayments(makeDb(), NOW)
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recipients: ['u-admin'] }),
    )
  })

  it('does not escalate twice', async () => {
    h.s.due = [due({ escalated_at: '2026-11-29T11:00:00Z' })]
    expect(await sweepPayments(makeDb(), NOW)).toEqual({ rechecked: 0, escalated: 0, cancelled: 1 })
    expect(h.notifyPaymentReview).not.toHaveBeenCalled()
  })

  it('does not notify when another run already claimed the payment', async () => {
    h.s.claimRows = []
    h.s.due = [due({})]
    expect(await sweepPayments(makeDb(), NOW)).toEqual({ rechecked: 0, escalated: 0, cancelled: 0 })
    expect(h.notifyPaymentReview).not.toHaveBeenCalled()
  })

  it('cancels awaiting_voucher payments older than 7 days, conditional on status', async () => {
    h.s.due = []
    expect(await sweepPayments(makeDb(), NOW)).toEqual({ rechecked: 0, escalated: 0, cancelled: 1 })
    const cancel = h.s.updates.find((u) => u.status === 'cancelled')
    expect(cancel).toEqual({ status: 'cancelled', decided_at: NOW.toISOString(), next_check_at: null })
    expect(h.s.eqs).toContainEqual(['status', 'awaiting_voucher'])
    const cutoff = new Date(NOW.getTime() - 7 * 86_400_000).toISOString()
    expect(h.s.ors[0]).toBe(`methods_sent_at.lt.${cutoff},and(methods_sent_at.is.null,created_at.lt.${cutoff})`)
  })
})
