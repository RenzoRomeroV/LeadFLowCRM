import type { PaymentMethodKind } from '@/types'

export interface PaymentSettingsInput {
  enabled: boolean
  bot_sends_methods: boolean
  ai_reviews_vouchers: boolean
  approver_user_ids: string[]
  backup_user_id: string | null
  retry_minutes: number
  approver_timeout_minutes: number
  amount_tolerance: number
  confirm_stage_id: string | null
  confirm_tag_id: string | null
  pending_message: string | null
  confirmed_message: string | null
  not_received_message: string | null
  handoff_message: string | null
  result_template_name: string | null
  followup_enabled: boolean
  followup_reminder_minutes: number
  followup_message: string | null
  followup_template_name: string | null
  approver_whatsapp_enabled: boolean
  approver_template_name: string | null
  /** { <auth user id>: "51XXXXXXXXX" } solo de encargados / respaldo. */
  approver_phones: Record<string, string>
}

export interface PaymentMethodInput {
  kind: PaymentMethodKind
  phone: string
  holder_name: string
  instructions: string | null
  active: boolean
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_TEXT = 1000

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function intInRange(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) return null
  return n
}

/** string → trimmed text or null when blank; undefined when invalid. */
function optText(v: unknown, max: number): string | null | undefined {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  if (s.length > max) return undefined
  return s === '' ? null : s
}

function optUuid(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  return typeof v === 'string' && UUID_RE.test(v) ? v : undefined
}

export function validatePaymentSettings(input: unknown): Result<PaymentSettingsInput> {
  if (!isRecord(input)) return fail('Solicitud inválida.')

  for (const key of ['enabled', 'bot_sends_methods', 'ai_reviews_vouchers'] as const) {
    if (typeof input[key] !== 'boolean') return fail(`El campo ${key} debe ser verdadero o falso.`)
  }

  const ids = input.approver_user_ids ?? []
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string' && UUID_RE.test(id))) {
    return fail('La lista de encargados no es válida.')
  }

  const retry = intInRange(input.retry_minutes, 1, 120)
  if (retry === null) return fail('Los minutos de reintento deben estar entre 1 y 120.')
  const timeout = intInRange(input.approver_timeout_minutes, 1, 240)
  if (timeout === null) return fail('Los minutos de espera del encargado deben estar entre 1 y 240.')

  const tol = typeof input.amount_tolerance === 'string' && input.amount_tolerance.trim() !== ''
    ? Number(input.amount_tolerance)
    : input.amount_tolerance
  if (typeof tol !== 'number' || !Number.isFinite(tol) || tol < 0) {
    return fail('La tolerancia del monto no puede ser negativa.')
  }

  const backup = optUuid(input.backup_user_id)
  const stage = optUuid(input.confirm_stage_id)
  const tag = optUuid(input.confirm_tag_id)
  if (backup === undefined || stage === undefined || tag === undefined) {
    return fail('Un identificador no es válido.')
  }

  const texts: Record<string, string | null> = {}
  for (const key of [
    'pending_message',
    'confirmed_message',
    'not_received_message',
    'handoff_message',
    'result_template_name',
    'followup_message',
    'followup_template_name',
    'approver_template_name',
  ] as const) {
    const v = optText(input[key], MAX_TEXT)
    if (v === undefined) return fail(`El texto ${key} supera los ${MAX_TEXT} caracteres.`)
    texts[key] = v
  }

  // Campos nuevos: si faltan, quedan apagados / por defecto.
  const followupEnabled = input.followup_enabled ?? false
  const approverWaEnabled = input.approver_whatsapp_enabled ?? false
  if (typeof followupEnabled !== 'boolean' || typeof approverWaEnabled !== 'boolean') {
    return fail('Los interruptores de seguimiento y aviso deben ser verdadero o falso.')
  }
  const reminder = intInRange(input.followup_reminder_minutes ?? 120, 15, 1380)
  if (reminder === null) return fail('Los minutos para el recordatorio deben estar entre 15 y 1380.')

  const phonesIn = input.approver_phones ?? {}
  if (!isRecord(phonesIn)) return fail('Los teléfonos de los encargados no son válidos.')
  const allowed = new Set<string>([...(ids as string[]), ...(backup ? [backup] : [])])
  const phones: Record<string, string> = {}
  for (const [userId, raw] of Object.entries(phonesIn)) {
    if (!UUID_RE.test(userId)) return fail('Un identificador de encargado no es válido.')
    if (raw === null || raw === undefined) continue
    if (typeof raw !== 'string') return fail('Un teléfono de encargado no es válido.')
    if (raw.trim() === '') continue
    if (!allowed.has(userId)) continue
    const local = normalizePeruPhone(raw.trim())
    if (!/^\d{9}$/.test(local)) return fail('El teléfono de cada encargado debe tener 9 dígitos.')
    phones[userId] = `51${local}`
  }

  return {
    ok: true,
    value: {
      enabled: input.enabled as boolean,
      bot_sends_methods: input.bot_sends_methods as boolean,
      ai_reviews_vouchers: input.ai_reviews_vouchers as boolean,
      approver_user_ids: Array.from(new Set(ids as string[])),
      backup_user_id: backup,
      retry_minutes: retry,
      approver_timeout_minutes: timeout,
      amount_tolerance: tol,
      confirm_stage_id: stage,
      confirm_tag_id: tag,
      pending_message: texts.pending_message,
      confirmed_message: texts.confirmed_message,
      not_received_message: texts.not_received_message,
      handoff_message: texts.handoff_message,
      result_template_name: texts.result_template_name,
      followup_enabled: followupEnabled,
      followup_reminder_minutes: reminder,
      followup_message: texts.followup_message,
      followup_template_name: texts.followup_template_name,
      approver_whatsapp_enabled: approverWaEnabled,
      approver_template_name: texts.approver_template_name,
      approver_phones: phones,
    },
  }
}

/** Quita espacios/guiones y el prefijo +51 / 51 de un celular peruano. */
export function normalizePeruPhone(raw: string): string {
  const digits = raw.replace(/[\s\-().]/g, '')
  if (digits.startsWith('+51')) return digits.slice(3)
  if (digits.length === 11 && digits.startsWith('51')) return digits.slice(2)
  return digits
}

export function validatePaymentMethod(input: unknown): Result<PaymentMethodInput> {
  if (!isRecord(input)) return fail('Solicitud inválida.')
  if (input.kind !== 'yape' && input.kind !== 'plin') return fail('El método debe ser Yape o Plin.')

  if (typeof input.phone !== 'string') return fail('El número es obligatorio.')
  const phone = normalizePeruPhone(input.phone)
  if (!/^\d{9}$/.test(phone)) return fail('El número debe tener 9 dígitos.')

  const holder = typeof input.holder_name === 'string' ? input.holder_name.trim() : ''
  if (holder.length < 1 || holder.length > 80) return fail('El titular debe tener entre 1 y 80 caracteres.')

  const instructions = optText(input.instructions, 500)
  if (instructions === undefined) return fail('Las instrucciones superan los 500 caracteres.')

  if (input.active !== undefined && typeof input.active !== 'boolean') return fail('El estado no es válido.')

  return {
    ok: true,
    value: {
      kind: input.kind,
      phone,
      holder_name: holder,
      instructions,
      active: input.active !== false,
    },
  }
}
