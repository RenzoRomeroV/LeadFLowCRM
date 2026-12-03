import { describe, expect, it } from 'vitest'
import { validatePaymentMethod, validatePaymentSettings } from './validate-settings'

const UUID = '3f2b8c1e-9d4a-4c5b-8e6f-1a2b3c4d5e6f'

const valid = {
  enabled: true,
  bot_sends_methods: true,
  ai_reviews_vouchers: false,
  approver_user_ids: [UUID],
  backup_user_id: null,
  retry_minutes: 5,
  approver_timeout_minutes: 10,
  amount_tolerance: 0,
  confirm_stage_id: null,
  confirm_tag_id: null,
  pending_message: 'Hola',
  confirmed_message: null,
  not_received_message: '',
  handoff_message: null,
  result_template_name: null,
}

describe('validatePaymentSettings', () => {
  it('accepts a valid settings payload', () => {
    const r = validatePaymentSettings(valid)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.approver_user_ids).toEqual([UUID])
      expect(r.value.not_received_message).toBeNull()
    }
  })

  it('rejects out-of-range minutes and negative tolerance', () => {
    expect(validatePaymentSettings({ ...valid, retry_minutes: 0 }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, retry_minutes: 121 }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, approver_timeout_minutes: 241 }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, amount_tolerance: -1 }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, approver_user_ids: ['nope'] }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, pending_message: 'x'.repeat(1001) }).ok).toBe(false)
    expect(validatePaymentSettings(null).ok).toBe(false)
  })
})

describe('validatePaymentSettings — seguimiento y aviso por WhatsApp', () => {
  const OTHER = '4a2b8c1e-9d4a-4c5b-8e6f-1a2b3c4d5e70'
  const BACKUP = '5a2b8c1e-9d4a-4c5b-8e6f-1a2b3c4d5e71'

  it('defaults the new fields to off when absent', () => {
    const r = validatePaymentSettings(valid)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.followup_enabled).toBe(false)
      expect(r.value.approver_whatsapp_enabled).toBe(false)
      expect(r.value.followup_reminder_minutes).toBe(120)
      expect(r.value.approver_phones).toEqual({})
    }
  })

  it('bounds the reminder minutes to 15..1380', () => {
    expect(validatePaymentSettings({ ...valid, followup_reminder_minutes: 14 }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, followup_reminder_minutes: 1381 }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, followup_reminder_minutes: 15 }).ok).toBe(true)
    expect(validatePaymentSettings({ ...valid, followup_reminder_minutes: 1380 }).ok).toBe(true)
  })

  it('normalizes approver phones and keeps only approvers / backup', () => {
    const r = validatePaymentSettings({
      ...valid,
      backup_user_id: BACKUP,
      approver_phones: { [UUID]: '+51 987 654 321', [BACKUP]: '912345678', [OTHER]: '999999999' },
    })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.approver_phones).toEqual({ [UUID]: '51987654321', [BACKUP]: '51912345678' })
  })

  it('drops blank phones and rejects invalid ones', () => {
    const blank = validatePaymentSettings({ ...valid, approver_phones: { [UUID]: '  ' } })
    expect(blank.ok && blank.value.approver_phones).toEqual({})
    expect(validatePaymentSettings({ ...valid, approver_phones: { [UUID]: '123' } }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, approver_phones: { nope: '987654321' } }).ok).toBe(false)
    expect(validatePaymentSettings({ ...valid, approver_phones: [] }).ok).toBe(false)
  })

  it('accepts the new template and message texts', () => {
    const r = validatePaymentSettings({
      ...valid,
      followup_enabled: true,
      followup_message: ' Hola ',
      followup_template_name: 'recordatorio',
      approver_whatsapp_enabled: true,
      approver_template_name: 'aviso',
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.followup_message).toBe('Hola')
      expect(r.value.followup_template_name).toBe('recordatorio')
      expect(r.value.approver_template_name).toBe('aviso')
    }
    expect(validatePaymentSettings({ ...valid, followup_message: 'x'.repeat(1001) }).ok).toBe(false)
  })
})

describe('validatePaymentMethod', () => {
  const base = { kind: 'yape', phone: '987654321', holder_name: 'Ana P.', instructions: '', active: true }

  it('normalizes a Peruvian phone (+51 / spaces) and rejects bad lengths', () => {
    const r = validatePaymentMethod({ ...base, phone: '+51 987 654 321' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.phone).toBe('987654321')
    expect(validatePaymentMethod({ ...base, phone: '12345' }).ok).toBe(false)
    expect(validatePaymentMethod({ ...base, phone: '9876543210' }).ok).toBe(false)
    expect(validatePaymentMethod({ ...base, holder_name: '' }).ok).toBe(false)
  })

  it('rejects an unknown method kind', () => {
    expect(validatePaymentMethod({ ...base, kind: 'paypal' }).ok).toBe(false)
  })
})
