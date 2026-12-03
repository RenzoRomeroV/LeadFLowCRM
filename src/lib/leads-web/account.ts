import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * The account that receives landing-page leads: the one with a designated
 * Leads Web user (`accounts.leads_web_user_id`). Before production had
 * several accounts this was "the oldest account", which only worked by
 * luck once real customers' accounts were migrated in next to it.
 */
export async function findLeadsWebAccount(db: SupabaseClient) {
  return db
    .from('accounts')
    .select('id, owner_user_id')
    .not('leads_web_user_id', 'is', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
}

/**
 * The identity gate shared by Leads Web and Tracking Solmit: only the
 * account's designated `leads_web_user_id` passes — checked in addition to
 * the normal role gate. Unset denies everyone, the owner included.
 */
export function isLeadsWebUser(ctx: {
  userId: string
  account: { leadsWebUserId: string | null }
}): boolean {
  return !!ctx.account.leadsWebUserId && ctx.userId === ctx.account.leadsWebUserId
}

/**
 * CORS for the public landing endpoints. Browsers send `Origin` and must be
 * on the allow-list; a request with no `Origin` is server-to-server (e.g. the
 * LeadFlow landing's own `/web/api/lead` forwarding a form), which the old
 * LeadFlow backend also accepted. Returns `null` when the request must be
 * rejected, `{}` for server-to-server, or the CORS headers to echo.
 */
export function resolveLandingCors(
  origin: string | null,
  corsFor: (origin: string | null) => Record<string, string> | null,
): Record<string, string> | null {
  if (!origin) return {}
  return corsFor(origin)
}

/** "+51 914 547 046" → "+51914547046" (the shape the old endpoint returned). */
export function compactPhone(display: string | null | undefined): string | null {
  if (!display) return null
  const compact = display.replace(/[^\d+]/g, '')
  return compact.length > 0 ? compact : null
}
