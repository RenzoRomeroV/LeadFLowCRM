import { describe, it, expect, vi } from 'vitest'
import { notifyPaymentReview } from './notify'

describe('notifyPaymentReview', () => {
  it('inserts one payment_review per recipient', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null })
    const db = { from: vi.fn(() => ({ insert })) } as never
    await notifyPaymentReview(db, {
      accountId: 'a',
      conversationId: 'c',
      contactId: 'k',
      recipients: ['u1', 'u2'],
      title: 'T',
      body: 'B',
    })
    expect(insert).toHaveBeenCalledTimes(1)
    const rows = insert.mock.calls[0][0]
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      account_id: 'a',
      user_id: 'u1',
      type: 'payment_review',
      conversation_id: 'c',
      contact_id: 'k',
      title: 'T',
      body: 'B',
    })
    expect(rows[1].user_id).toBe('u2')
  })

  it('never throws', async () => {
    const db = {
      from: () => {
        throw new Error('boom')
      },
    } as never
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(
      notifyPaymentReview(db, {
        accountId: 'a',
        conversationId: 'c',
        contactId: 'k',
        recipients: ['u'],
        title: '',
        body: '',
      }),
    ).resolves.toBeUndefined()
  })
})

describe('notifyPaymentReview + WhatsApp', () => {
  it('inserts the CRM notification before calling the WhatsApp notifier, and survives its failure', async () => {
    vi.resetModules()
    const order: string[] = []
    vi.doMock('./approver-whatsapp', () => ({
      notifyApproversByWhatsApp: vi.fn(async () => {
        order.push('wa')
        throw new Error('meta down')
      }),
    }))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { notifyPaymentReview: notify } = await import('./notify')
    const insert = vi.fn(async () => {
      order.push('insert')
      return { error: null }
    })
    const db = { from: vi.fn(() => ({ insert })) } as never
    await expect(
      notify(db, {
        accountId: 'a',
        conversationId: 'c',
        contactId: null,
        recipients: ['u1'],
        title: 'T',
        body: 'B',
      }),
    ).resolves.toBeUndefined()
    expect(order).toEqual(['insert', 'wa'])
    vi.doUnmock('./approver-whatsapp')
  })
})
