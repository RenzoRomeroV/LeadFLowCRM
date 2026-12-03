import type { SupabaseClient } from '@supabase/supabase-js'
import type { PriceSettings } from '@/types'
import { loadPaymentSettingsRaw, resolveApprovers } from '@/lib/payments/config'

/** Configuración de precios de la cuenta. Null sin fila (todo apagado). */
export async function loadPriceSettings(
  db: SupabaseClient,
  accountId: string,
): Promise<PriceSettings | null> {
  const { data, error } = await db
    .from('ai_price_settings')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) console.error('[prices] no se pudo leer la configuración de precios', error)
  return (data as PriceSettings | null) ?? null
}

/** Los productos entran al prompt si se pidió explícitamente o si Cobros está activo. */
export function shouldIncludeProducts(
  priceSettings: PriceSettings | null,
  paymentsEnabled: boolean,
): boolean {
  return paymentsEnabled || priceSettings?.use_products === true
}

/**
 * Quién resuelve una duda de precio: los aprobadores de cobros si hay fila de
 * payment_settings con aprobadores válidos; si no, el agente de traspaso de la
 * IA (si sigue siendo miembro agente o más); si no, owners/admins.
 */
export async function resolvePriceApprovers(
  db: SupabaseClient,
  accountId: string,
): Promise<string[]> {
  const paymentSettings = await loadPaymentSettingsRaw(db, accountId)
  if (paymentSettings && (paymentSettings.approver_user_ids ?? []).length > 0) {
    const { data } = await db
      .from('profiles')
      .select('user_id')
      .eq('account_id', accountId)
      .in('account_role', ['agent', 'admin', 'owner'])
    const configured = new Set(paymentSettings.approver_user_ids)
    const valid = ((data ?? []) as { user_id: string }[])
      .map((m) => m.user_id)
      .filter((id) => configured.has(id))
    if (valid.length > 0) return valid
  }

  const { data: ai } = await db
    .from('ai_configs')
    .select('handoff_agent_id')
    .eq('account_id', accountId)
    .maybeSingle()
  const handoff = (ai as { handoff_agent_id: string | null } | null)?.handoff_agent_id
  if (handoff) {
    const { data } = await db
      .from('profiles')
      .select('user_id')
      .eq('account_id', accountId)
      .eq('user_id', handoff)
      .in('account_role', ['agent', 'admin', 'owner'])
    if (((data ?? []) as unknown[]).length > 0) return [handoff]
  }

  // Sin aprobadores configurados: owners/admins (misma regla que Cobros).
  return resolveApprovers(db, accountId, { approver_user_ids: [] })
}
