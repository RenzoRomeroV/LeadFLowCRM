import type { SupabaseClient } from '@supabase/supabase-js'

const LIMA = 'America/Lima'
/** Lima no tiene horario de verano: siempre UTC-5. */
const LIMA_OFFSET_HOURS = 5

function monthKey(d: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit' }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year')?.value
  const m = parts.find((p) => p.type === 'month')?.value
  return `${y}-${m}`
}

/**
 * Suma por moneda los pagos confirmados cuyo `confirmed_at` cae en el mes
 * calendario actual de `tz` (Lima por defecto). Excluye anulados y de otros meses.
 */
export function monthlyCollected(
  payments: Array<{ status: string; amount: number | null; confirmed_at: string | null; currency: string }>,
  now: Date,
  tz = LIMA,
): Record<string, number> {
  const current = monthKey(now, tz)
  const cents: Record<string, number> = {}
  for (const p of payments) {
    if (p.status !== 'confirmed' || !p.confirmed_at || p.amount == null) continue
    const at = new Date(p.confirmed_at)
    if (Number.isNaN(at.getTime()) || monthKey(at, tz) !== current) continue
    cents[p.currency] = (cents[p.currency] ?? 0) + Math.round(Number(p.amount) * 100)
  }
  return Object.fromEntries(Object.entries(cents).map(([c, v]) => [c, v / 100]))
}

/** Instante UTC en que empezo el mes actual en Lima (medianoche local = 05:00Z). */
export function monthStartUtcIso(now: Date): string {
  const lima = new Date(now.getTime() - LIMA_OFFSET_HOURS * 3_600_000)
  return new Date(Date.UTC(lima.getUTCFullYear(), lima.getUTCMonth(), 1, LIMA_OFFSET_HOURS)).toISOString()
}

/**
 * "Cobrado este mes" para el panel. `null` si la cuenta no tiene cobros
 * activos (la tarjeta no se muestra). Lee con el cliente del usuario (RLS de miembros).
 */
export async function loadMonthlyCollected(
  db: SupabaseClient,
  accountId: string,
  now = new Date(),
): Promise<Record<string, number> | null> {
  const { data: settings } = await db
    .from('payment_settings')
    .select('enabled')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!(settings as { enabled?: boolean } | null)?.enabled) return null
  const { data, error } = await db
    .from('payments')
    .select('status, amount, confirmed_at, currency')
    .eq('account_id', accountId)
    .eq('status', 'confirmed')
    .gte('confirmed_at', monthStartUtcIso(now))
    .limit(5000)
  if (error) throw error
  return monthlyCollected(
    (data ?? []) as Array<{ status: string; amount: number | null; confirmed_at: string | null; currency: string }>,
    now,
  )
}
