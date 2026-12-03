import type { SupabaseClient } from '@supabase/supabase-js'
import type { PaymentMethod, PaymentSettings } from '@/types'

/** Mensajes al cliente cuando la cuenta no personalizó el texto. */
export const DEFAULT_PAYMENT_MESSAGES = {
  pending_message: 'Recibimos tu comprobante 🙌 Lo estamos validando y te confirmamos en unos minutos.',
  confirmed_message: '✅ ¡Pago confirmado! Gracias, {nombre}.',
  not_received_message:
    'Nuestro equipo revisó y aún no nos llega tu pago. ¿Podrías revisar en tu app si se completó? Si ya se debitó, envíanos una captura del detalle del movimiento.',
  handoff_message: 'Te comunico con un asesor para coordinar el pago 🙌',
  followup_message: '¿Pudiste realizar el pago? Si ya lo hiciste, envíanos la captura del comprobante 🙌',
} as const

const MESSAGE_KEYS = Object.keys(DEFAULT_PAYMENT_MESSAGES) as (keyof typeof DEFAULT_PAYMENT_MESSAGES)[]

/**
 * Configuración de cobros de la cuenta. Devuelve null si no hay fila o está
 * apagada (todo apagado por defecto).
 */
export async function loadPaymentSettings(
  db: SupabaseClient,
  accountId: string,
): Promise<(PaymentSettings & { methods: PaymentMethod[] }) | null> {
  const { data: row } = await db
    .from('payment_settings')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!row || (row as PaymentSettings).enabled !== true) return null

  const settings = { ...(row as PaymentSettings) }
  for (const key of MESSAGE_KEYS) {
    const value = settings[key]
    if (typeof value !== 'string' || value.trim() === '') {
      settings[key] = DEFAULT_PAYMENT_MESSAGES[key]
    }
  }

  const { data: methods, error: methodsError } = await db
    .from('payment_methods')
    .select('*')
    .eq('account_id', accountId)
    .eq('active', true)
    .order('position', { ascending: true })

  if (methodsError) console.error('[payments] no se pudieron leer los métodos de cobro', methodsError)

  return { ...settings, methods: (methods ?? []) as PaymentMethod[] }
}

/**
 * Configuración tal cual está guardada (con textos por defecto), SIN exigir
 * `enabled`: sirve para que un humano cierre un pago ya en revisión aunque la
 * función se haya apagado después. Null solo si no hay fila.
 */
export async function loadPaymentSettingsRaw(
  db: SupabaseClient,
  accountId: string,
): Promise<PaymentSettings | null> {
  const { data: row } = await db
    .from('payment_settings')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!row) return null
  const settings = { ...(row as PaymentSettings) }
  for (const key of MESSAGE_KEYS) {
    const value = settings[key]
    if (typeof value !== 'string' || value.trim() === '') {
      settings[key] = DEFAULT_PAYMENT_MESSAGES[key]
    }
  }
  return settings
}

/**
 * Ids (auth user id = profiles.user_id) que pueden aprobar pagos: los
 * configurados que siguen siendo miembros con rol agent o superior; si no
 * queda ninguno, los owner/admin de la cuenta.
 */
export async function resolveApprovers(
  db: SupabaseClient,
  accountId: string,
  settings: Pick<PaymentSettings, 'approver_user_ids'>,
): Promise<string[]> {
  const { data } = await db
    .from('profiles')
    .select('user_id, account_role')
    .eq('account_id', accountId)
    .in('account_role', ['agent', 'admin', 'owner'])
  const members = (data ?? []) as { user_id: string; account_role: string }[]

  const configured = new Set(settings.approver_user_ids ?? [])
  const picked = members.filter((m) => configured.has(m.user_id)).map((m) => m.user_id)
  if (picked.length > 0) return picked
  return members
    .filter((m) => m.account_role === 'owner' || m.account_role === 'admin')
    .map((m) => m.user_id)
}

/** URL pública de un objeto del bucket `chat-media` (bucket público, ver 023_chat_media.sql). */
export function publicQrUrl(path: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')
  return `${base}/storage/v1/object/public/chat-media/${path.replace(/^\/+/, '')}`
}
