import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  loadPaymentSettingsRaw: vi.fn(),
  resolveTemplateRow: vi.fn(),
  sendTemplateMessage: vi.fn(),
}))
vi.mock('./config', () => ({ loadPaymentSettingsRaw: h.loadPaymentSettingsRaw }))
vi.mock('@/lib/whatsapp/template-body', () => ({ resolveTemplateRow: h.resolveTemplateRow }))
vi.mock('@/lib/whatsapp/meta-api', () => ({ sendTemplateMessage: h.sendTemplateMessage }))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (s: string) => `dec:${s}` }))

import { notifyApproversByWhatsApp } from './approver-whatsapp'

const db = {
  from: () => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({ data: { phone_number_id: 'pn1', access_token: 'tok' } }),
      }),
    }),
  }),
} as never

const SETTINGS = {
  approver_whatsapp_enabled: true,
  approver_template_name: 'aviso_pago',
  approver_phones: { u1: '51911111111', u2: '51922222222' } as Record<string, string>,
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  h.loadPaymentSettingsRaw.mockResolvedValue({ ...SETTINGS })
  h.resolveTemplateRow.mockResolvedValue({
    row: { status: 'APPROVED', body_text: 'Hay un pago por revisar', header_type: null },
    malformed: false,
    language: 'es',
  })
  h.sendTemplateMessage.mockResolvedValue({ messageId: 'm' })
})

describe('notifyApproversByWhatsApp', () => {
  it('sends to recipients with a phone, with the template language', async () => {
    await notifyApproversByWhatsApp(db, { accountId: 'a', recipients: ['u1', 'u3', 'u2'] })
    expect(h.sendTemplateMessage).toHaveBeenCalledTimes(2)
    expect(h.sendTemplateMessage.mock.calls[0][0]).toMatchObject({
      phoneNumberId: 'pn1',
      accessToken: 'dec:tok',
      to: '51911111111',
      templateName: 'aviso_pago',
      language: 'es',
    })
    expect(h.sendTemplateMessage.mock.calls[1][0].to).toBe('51922222222')
  })

  it('sends nothing when disabled', async () => {
    h.loadPaymentSettingsRaw.mockResolvedValue({ ...SETTINGS, approver_whatsapp_enabled: false })
    await notifyApproversByWhatsApp(db, { accountId: 'a', recipients: ['u1'] })
    expect(h.sendTemplateMessage).not.toHaveBeenCalled()
  })

  it('sends nothing when the template has variables or is not approved', async () => {
    h.resolveTemplateRow.mockResolvedValue({
      row: { status: 'APPROVED', body_text: 'Hola {{1}}' },
      malformed: false,
      language: 'es',
    })
    await notifyApproversByWhatsApp(db, { accountId: 'a', recipients: ['u1'] })
    h.resolveTemplateRow.mockResolvedValue({
      row: { status: 'PENDING', body_text: 'Hola' },
      malformed: false,
      language: 'es',
    })
    await notifyApproversByWhatsApp(db, { accountId: 'a', recipients: ['u1'] })
    expect(h.sendTemplateMessage).not.toHaveBeenCalled()
  })

  it('never throws and keeps going when Meta fails for one recipient', async () => {
    h.sendTemplateMessage.mockRejectedValueOnce(new Error('meta down'))
    await expect(
      notifyApproversByWhatsApp(db, { accountId: 'a', recipients: ['u1', 'u2'] }),
    ).resolves.toBeUndefined()
    expect(h.sendTemplateMessage).toHaveBeenCalledTimes(2)
  })
})
