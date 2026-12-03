import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  engineSendText: vi.fn(),
  engineSendTemplate: vi.fn(),
  resolveTemplateRow: vi.fn(),
  systemSender: vi.fn(),
  loadPaymentSettingsRaw: vi.fn(),
  s: {
    settings: [] as Record<string, unknown>[],
    payments: [] as Record<string, unknown>[],
    conv: { last_inbound_at: null as string | null, ai_autoreply_disabled: false, assigned_agent_id: null as string | null },
    customerMsgs: [] as unknown[],
    claimRows: [{ id: 'p1' }] as { id: string }[],
    updates: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.engineSendText }))
vi.mock('@/lib/automations/meta-send', () => ({ engineSendTemplate: h.engineSendTemplate }))
vi.mock('@/lib/whatsapp/template-body', () => ({ resolveTemplateRow: h.resolveTemplateRow }))
vi.mock('./config', () => ({ loadPaymentSettingsRaw: h.loadPaymentSettingsRaw }))
vi.mock('@/lib/prices/question', () => ({ systemSender: h.systemSender }))

import { sweepFollowups } from './followup'

function makeDb() {
  return {
    from: (table: string) => {
      let op = 'select'
      const chain: Record<string, unknown> = {}
      for (const m of ['eq', 'not', 'lte', 'gt', 'or', 'is', 'select', 'order']) chain[m] = () => chain
      chain.update = (row: Record<string, unknown>) => {
        op = 'update'
        h.s.updates.push(row)
        return chain
      }
      chain.limit = () =>
        Promise.resolve({
          data: table === 'messages' ? h.s.customerMsgs : h.s.payments,
          error: null,
        })
      chain.maybeSingle = () => Promise.resolve({ data: h.s.conv, error: null })
      chain.then = (res: (v: unknown) => unknown) =>
        Promise.resolve(
          table === 'payment_settings'
            ? { data: h.s.settings, error: null }
            : { data: op === 'update' ? h.s.claimRows : null, error: null },
        ).then(res)
      return chain
    },
  } as never
}

const NOW = new Date('2026-11-29T12:00:00Z')
const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3600_000).toISOString()
const settings = (extra: Record<string, unknown> = {}) => ({
  account_id: 'a1',
  enabled: true,
  followup_enabled: true,
  followup_reminder_minutes: 120,
  followup_message: 'Hola, ¿pudiste pagar?',
  followup_template_name: 'seguimiento_pago',
  ...extra,
})
const payment = (extra: Record<string, unknown> = {}) => ({
  id: 'p1',
  account_id: 'a1',
  conversation_id: 'c1',
  contact_id: 'k1',
  methods_sent_at: hoursAgo(3),
  reminder_sent_at: null,
  followup_sent_at: null,
  ...extra,
})

beforeEach(() => {
  vi.clearAllMocks()
  h.systemSender.mockResolvedValue('owner1')
  h.resolveTemplateRow.mockResolvedValue({ language: 'es_PE' })
  h.s.settings = [settings()]
  h.loadPaymentSettingsRaw.mockImplementation(async () => h.s.settings[0] ?? null)
  h.s.payments = [payment()]
  h.s.conv = { last_inbound_at: hoursAgo(3), ai_autoreply_disabled: false, assigned_agent_id: null }
  h.s.customerMsgs = []
  h.s.claimRows = [{ id: 'p1' }]
  h.s.updates = []
})

describe('sweepFollowups', () => {
  it('envía el recordatorio por texto una vez', async () => {
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 1, templates: 0 })
    expect(h.engineSendText).toHaveBeenCalledOnce()
    expect(h.engineSendText.mock.calls[0][0]).toMatchObject({ text: 'Hola, ¿pudiste pagar?', userId: 'owner1' })
    expect(h.s.updates[0]).toHaveProperty('reminder_sent_at')
  })

  it('no recuerda de nuevo si ya se envió', async () => {
    h.s.payments = [payment({ reminder_sent_at: hoursAgo(1) })]
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('no envía nada si el cliente escribió después del QR', async () => {
    h.s.customerMsgs = [{ id: 'm1' }]
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.engineSendTemplate).not.toHaveBeenCalled()
  })

  it('no envía si hay un humano atendiendo (IA en pausa)', async () => {
    h.s.conv.ai_autoreply_disabled = true
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('con la ventana cerrada envía la plantilla con su idioma, no texto', async () => {
    h.s.conv.last_inbound_at = hoursAgo(30)
    h.s.payments = [payment({ methods_sent_at: hoursAgo(30) })]
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 1 })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.engineSendTemplate.mock.calls[0][0]).toMatchObject({
      templateName: 'seguimiento_pago',
      language: 'es_PE',
      userId: 'owner1',
    })
    expect(h.s.updates[0]).toHaveProperty('followup_sent_at')
  })

  it('la plantilla no se repite si ya se envió', async () => {
    h.s.conv.last_inbound_at = hoursAgo(30)
    h.s.payments = [payment({ methods_sent_at: hoursAgo(30), followup_sent_at: hoursAgo(1) })]
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendTemplate).not.toHaveBeenCalled()
  })

  it('sin plantilla configurada y ventana cerrada no envía nada', async () => {
    h.s.settings = [settings({ followup_template_name: null })]
    h.s.conv.last_inbound_at = hoursAgo(30)
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendTemplate).not.toHaveBeenCalled()
  })

  it('no hace nada con followup_enabled=false', async () => {
    h.s.settings = []
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('no hace nada si el interruptor general de cobros está apagado', async () => {
    h.s.settings = [settings({ enabled: false })]
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.engineSendTemplate).not.toHaveBeenCalled()
  })

  it('no envía recordatorio si la conversación tiene un agente asignado', async () => {
    h.s.conv.assigned_agent_id = 'agent1'
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('no envía la plantilla si la conversación tiene un agente asignado', async () => {
    h.s.conv.assigned_agent_id = 'agent1'
    h.s.conv.last_inbound_at = hoursAgo(30)
    h.s.payments = [payment({ methods_sent_at: hoursAgo(30) })]
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendTemplate).not.toHaveBeenCalled()
  })

  it('claim perdido: no envía', async () => {
    h.s.claimRows = []
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('si falla el envío no lanza ni reintenta', async () => {
    h.engineSendText.mockRejectedValueOnce(new Error('boom'))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await sweepFollowups(makeDb(), NOW)
    expect(r).toEqual({ reminders: 0, templates: 0 })
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})
