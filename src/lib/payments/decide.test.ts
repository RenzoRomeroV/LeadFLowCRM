import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  loadPaymentSettingsRaw: vi.fn(),
  resolveApprovers: vi.fn(),
  notifyPaymentReview: vi.fn(),
  engineSendText: vi.fn(),
  engineSendTemplate: vi.fn(),
  resolveTemplateRow: vi.fn(),
  s: {
    payment: null as Record<string, unknown> | null,
    role: 'agent' as string | null,
    conv: { last_inbound_at: null as string | null, assigned_agent_id: null as string | null },
    updateError: null as { code?: string } | null,
    updateRows: [{ id: 'pay-1' }] as { id: string }[],
    updates: [] as Record<string, unknown>[],
    upserts: [] as Record<string, unknown>[],
    rpcs: [] as Record<string, unknown>[],
    repeatedRows: [] as { id: string }[],
    contactName: 'Ana' as string,
    eqs: [] as unknown[][],
  },
}))

vi.mock('./config', () => ({
  loadPaymentSettingsRaw: h.loadPaymentSettingsRaw,
  resolveApprovers: h.resolveApprovers,
}))
vi.mock('./notify', () => ({ notifyPaymentReview: h.notifyPaymentReview }))
vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.engineSendText }))
vi.mock('@/lib/whatsapp/template-body', () => ({ resolveTemplateRow: h.resolveTemplateRow }))
vi.mock('@/lib/automations/meta-send', () => ({ engineSendTemplate: h.engineSendTemplate }))

import { confirmPayment, deliverPaymentResult, markNotReceived } from './decide'

function makeDb() {
  return {
    rpc: (_fn: string, args: Record<string, unknown>) => {
      h.s.rpcs.push(args)
      return Promise.resolve({ data: 'moved', error: null })
    },
    from: (table: string) => {
      let op = 'select'
      const chain: Record<string, unknown> = {}
      const result = () => {
        if (table === 'payments' && op === 'update') {
          return { data: h.s.updateError ? null : h.s.updateRows, error: h.s.updateError }
        }
        if (table === 'payments' && op === 'select') return { data: h.s.repeatedRows, error: null }
        return { data: null, error: null }
      }
      chain.eq = (...a: unknown[]) => {
        h.s.eqs.push([table, op, ...a])
        return chain
      }
      chain.neq = (...a: unknown[]) => {
        h.s.eqs.push([table, op, 'neq', ...a])
        return chain
      }
      chain.limit = () => chain
      chain.select = () => chain
      chain.update = (row: Record<string, unknown>) => {
        op = 'update'
        h.s.updates.push(row)
        return chain
      }
      chain.upsert = (row: Record<string, unknown>) => {
        h.s.upserts.push(row)
        return Promise.resolve({ error: null })
      }
      chain.maybeSingle = () => {
        if (table === 'payments') return Promise.resolve({ data: h.s.payment, error: null })
        if (table === 'contacts') return Promise.resolve({ data: { name: h.s.contactName, phone: '51999' }, error: null })
        if (table === 'conversations') return Promise.resolve({ data: h.s.conv, error: null })
        if (table === 'profiles') {
          return Promise.resolve({
            data: h.s.role ? { account_role: h.s.role, full_name: 'Luis' } : null,
            error: null,
          })
        }
        return Promise.resolve({ data: null, error: null })
      }
      chain.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res)
      return chain
    },
  } as never
}

const SETTINGS = {
  confirm_stage_id: 'stage-1',
  confirm_tag_id: 'tag-1',
  confirmed_message: '✅ ¡Pago confirmado! Gracias, {nombre}.',
  not_received_message: 'aún no nos llega',
  result_template_name: null as string | null,
  retry_minutes: 10,
  approver_user_ids: ['u-appr'],
  backup_user_id: null,
}
const hoursAgo = (n: number) => new Date(Date.now() - n * 3600_000).toISOString()
const base = { accountId: 'acc', paymentId: 'pay-1', actorUserId: 'u-appr' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  Object.assign(h.s, {
    payment: {
      id: 'pay-1',
      account_id: 'acc',
      conversation_id: 'conv',
      contact_id: 'ct',
      deal_id: 'deal-1',
      method_kind: 'plin',
      status: 'in_review',
      retry_count: 0,
    },
    role: 'agent',
    conv: { last_inbound_at: hoursAgo(1), assigned_agent_id: 'u-assignee' },
    updateError: null,
    updateRows: [{ id: 'pay-1' }],
    updates: [],
    upserts: [],
    rpcs: [],
    repeatedRows: [],
    contactName: 'Ana',
    eqs: [],
  })
  h.loadPaymentSettingsRaw.mockResolvedValue({ ...SETTINGS })
  h.resolveApprovers.mockResolvedValue(['u-appr'])
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'm' })
  h.engineSendTemplate.mockResolvedValue({ whatsapp_message_id: 't' })
  h.resolveTemplateRow.mockResolvedValue({ row: {}, malformed: false, language: 'es_PE' })
})

describe('confirmPayment', () => {
  it('confirms, moves the deal as system, tags and thanks the customer', async () => {
    const res = await confirmPayment(makeDb(), { ...base, amount: 150, operationNumber: ' 123456 ' })
    expect(res).toEqual({ ok: true })
    expect(h.s.updates[0]).toMatchObject({
      status: 'confirmed',
      amount: 150,
      operation_number: '123456',
      confirmed_by: 'u-appr',
      next_check_at: null,
    })
    expect(h.s.rpcs[0]).toEqual({
      p_deal_id: 'deal-1',
      p_to_stage_id: 'stage-1',
      p_actor: 'system',
      p_reason: 'Pago Plin S/ 150 confirmado por Luis',
    })
    expect(h.s.upserts[0]).toEqual({ contact_id: 'ct', tag_id: 'tag-1' })
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: '✅ ¡Pago confirmado! Gracias, Ana.', conversationId: 'conv' }),
    )
  })

  it('warns with operation_seen when the operation number is in another attempt, unless acknowledged', async () => {
    h.s.repeatedRows = [{ id: 'other' }]
    const res = await confirmPayment(makeDb(), { ...base, amount: 150, operationNumber: '123' })
    expect(res).toEqual({ ok: false, error: 'operation_seen' })
    expect(h.s.updates).toHaveLength(0)
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.s.eqs).toContainEqual(['payments', 'select', 'operation_number', '123'])
    expect(h.s.eqs).toContainEqual(['payments', 'select', 'account_id', 'acc'])
    expect(h.s.eqs).toContainEqual(['payments', 'select', 'neq', 'status', 'cancelled'])
    expect(h.s.eqs).toContainEqual(['payments', 'select', 'neq', 'id', 'pay-1'])

    const ack = await confirmPayment(makeDb(), {
      ...base,
      amount: 150,
      operationNumber: '123',
      acknowledgeRepeated: true,
    })
    expect(ack).toEqual({ ok: true })
  })

  it('checks the AI-read operation number when none was typed', async () => {
    h.s.repeatedRows = [{ id: 'other' }]
    h.s.payment = { ...(h.s.payment as object), ai_check: { operationNumber: '777', flags: [] } }
    const res = await confirmPayment(makeDb(), { ...base, amount: 1, operationNumber: null })
    expect(res).toEqual({ ok: false, error: 'operation_seen' })
    expect(h.s.eqs).toContainEqual(['payments', 'select', 'operation_number', '777'])
  })

  it('does not look for repeated operations when there is no operation number', async () => {
    h.s.repeatedRows = [{ id: 'other' }]
    const res = await confirmPayment(makeDb(), { ...base, amount: 1, operationNumber: null })
    expect(res).toEqual({ ok: true })
    expect(h.s.eqs.find((e) => e[2] === 'operation_number')).toBeUndefined()
  })

  it('drops ", {nombre}" from the confirmed message when the contact has no name', async () => {
    h.s.contactName = ''
    await confirmPayment(makeDb(), { ...base, amount: 150, operationNumber: null })
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ text: '✅ ¡Pago confirmado! Gracias.' }))
  })

  it('scopes the in_review lookup and the confirm update by account, id and status', async () => {
    await confirmPayment(makeDb(), { ...base, amount: 150, operationNumber: null })
    expect(h.s.eqs).toContainEqual(['payments', 'select', 'account_id', 'acc'])
    expect(h.s.eqs).toContainEqual(['payments', 'select', 'id', 'pay-1'])
    expect(h.s.eqs).toContainEqual(['payments', 'update', 'account_id', 'acc'])
    expect(h.s.eqs).toContainEqual(['payments', 'update', 'id', 'pay-1'])
    expect(h.s.eqs).toContainEqual(['payments', 'update', 'status', 'in_review'])
  })

  it('returns operation_repeated on unique violation', async () => {
    h.s.updateError = { code: '23505' }
    const res = await confirmPayment(makeDb(), { ...base, amount: 150, operationNumber: '999' })
    expect(res).toEqual({ ok: false, error: 'operation_repeated' })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.s.rpcs).toHaveLength(0)
  })

  it('only approvers or admins can decide', async () => {
    h.resolveApprovers.mockResolvedValue(['someone-else'])
    expect(await confirmPayment(makeDb(), { ...base, amount: 1, operationNumber: null })).toEqual({
      ok: false,
      error: 'forbidden',
    })
    h.s.role = 'viewer'
    expect(await confirmPayment(makeDb(), { ...base, amount: 1, operationNumber: null })).toEqual({
      ok: false,
      error: 'forbidden',
    })
    expect(h.s.updates).toHaveLength(0)
    h.s.role = 'admin'
    expect(await confirmPayment(makeDb(), { ...base, amount: 1, operationNumber: null })).toEqual({ ok: true })
  })

  it('returns not_in_review and sends nothing when the confirm race is lost', async () => {
    h.s.updateRows = []
    const res = await confirmPayment(makeDb(), { ...base, amount: 150, operationNumber: '1' })
    expect(res).toEqual({ ok: false, error: 'not_in_review' })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.engineSendTemplate).not.toHaveBeenCalled()
    expect(h.notifyPaymentReview).not.toHaveBeenCalled()
    expect(h.s.rpcs).toHaveLength(0)
  })

  it('still notifies a person when settings are missing', async () => {
    h.loadPaymentSettingsRaw.mockResolvedValue(null)
    h.s.role = 'admin'
    const res = await confirmPayment(makeDb(), { ...base, amount: 5, operationNumber: null })
    expect(res).toEqual({ ok: true })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recipients: ['u-assignee'], title: expect.stringContaining('quedó registrada') }),
    )
  })

  it('still notifies a person when the payment has no contact', async () => {
    h.s.payment = { ...(h.s.payment as object), contact_id: null }
    await confirmPayment(makeDb(), { ...base, amount: 5, operationNumber: null })
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ contactId: null }),
    )
  })

  it('rejects missing or already-decided payments', async () => {
    h.s.payment = null
    expect(await confirmPayment(makeDb(), { ...base, amount: 1, operationNumber: null })).toEqual({
      ok: false,
      error: 'not_found',
    })
    h.s.payment = { ...SETTINGS, id: 'pay-1', status: 'confirmed' }
    expect(await confirmPayment(makeDb(), { ...base, amount: 1, operationNumber: null })).toEqual({
      ok: false,
      error: 'not_in_review',
    })
  })
})

describe('markNotReceived', () => {
  it('first not-received schedules a recheck; the second is final and messages the customer', async () => {
    const first = await markNotReceived(makeDb(), base)
    expect(first).toEqual({ ok: true, final: false })
    expect(h.s.updates[0]).toMatchObject({ retry_count: 1 })
    expect(typeof h.s.updates[0].next_check_at).toBe('string')
    expect(h.engineSendText).not.toHaveBeenCalled()

    h.s.payment = { ...(h.s.payment as object), retry_count: 1 }
    const second = await markNotReceived(makeDb(), base)
    expect(second).toEqual({ ok: true, final: true })
    expect(h.s.updates[1]).toMatchObject({ status: 'not_received', next_check_at: null })
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ text: 'aún no nos llega' }))
  })

  it('scopes the not_received updates by account and status', async () => {
    await markNotReceived(makeDb(), base)
    expect(h.s.eqs).toContainEqual(['payments', 'update', 'account_id', 'acc'])
    expect(h.s.eqs).toContainEqual(['payments', 'update', 'status', 'in_review'])
  })
})

describe('deliverPaymentResult', () => {
  const args = {
    accountId: 'acc',
    conversationId: 'conv',
    contactId: 'ct',
    userId: 'u',
    text: 'hola',
  }

  it('uses the template when the 24h window is closed', async () => {
    h.s.conv.last_inbound_at = hoursAgo(30)
    const res = await deliverPaymentResult(makeDb(), {
      ...args,
      settings: { ...SETTINGS, result_template_name: 'pago_resultado' },
    })
    expect(res).toBe('template')
    expect(h.engineSendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ templateName: 'pago_resultado', conversationId: 'conv', language: 'es_PE' }),
    )
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('notifies the assignee with the phone when the window is closed and there is no template', async () => {
    h.s.conv.last_inbound_at = hoursAgo(30)
    const res = await deliverPaymentResult(makeDb(), { ...args, settings: SETTINGS })
    expect(res).toBe('notified')
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        recipients: ['u-assignee'],
        title:
          '⚠️ No pude avisarle a Ana el resultado de su pago porque venció la ventana de 24 h de WhatsApp. Envía una plantilla o llama al 51999.',
      }),
    )
  })

  it('falls back to notifying when the template send fails', async () => {
    h.s.conv.last_inbound_at = hoursAgo(30)
    h.engineSendTemplate.mockRejectedValue(new Error('template paused'))
    const res = await deliverPaymentResult(makeDb(), {
      ...args,
      settings: { ...SETTINGS, result_template_name: 'pago_resultado' },
    })
    expect(res).toBe('notified')
    expect(h.notifyPaymentReview).toHaveBeenCalledTimes(1)
  })

  it('uses a different text when the window is open but the send fails, and omits an empty phone', async () => {
    h.engineSendText.mockRejectedValue(new Error('boom'))
    const res = await deliverPaymentResult(makeDb(), { ...args, settings: SETTINGS })
    expect(res).toBe('notified')
    const title = h.notifyPaymentReview.mock.calls[0][1].title as string
    expect(title).toBe('⚠️ No pude enviarle a Ana el resultado de su pago por WhatsApp. Escríbele o llama al 51999.')
    expect(title).not.toContain('ventana')
  })

  it('notifies the approvers when nobody is assigned', async () => {
    h.s.conv = { last_inbound_at: null, assigned_agent_id: null }
    const res = await deliverPaymentResult(makeDb(), { ...args, settings: SETTINGS })
    expect(res).toBe('notified')
    expect(h.notifyPaymentReview).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recipients: ['u-appr'] }),
    )
  })
})
