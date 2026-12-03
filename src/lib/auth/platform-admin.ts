import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from './admin-client'
import { UnauthorizedError, ForbiddenError } from './account'
import { getT } from '@/lib/i18n/translate'

const t = getT('LibErrors.auth')

export interface PlatformAdminContext {
  userId: string
}

/**
 * The SuperAdministrador gate (RQ2026-1003) — a platform-wide
 * allowlist, not a per-account role. Every `/api/superadmin/*` route
 * calls this FIRST, before touching any cross-tenant data; the lookup
 * itself goes through the service-role client since `platform_admins`
 * has no RLS policy any session-scoped client could read.
 */
export async function requirePlatformAdmin(): Promise<PlatformAdminContext> {
  const supabase = await createClient()
  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser()
  if (userErr || !user) {
    throw new UnauthorizedError()
  }

  const { data } = await supabaseAdmin()
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle()

  if (!data) {
    throw new ForbiddenError(t('notPlatformAdmin'))
  }

  return { userId: user.id }
}

/**
 * Boolean form of `requirePlatformAdmin` for UI decisions (which nav to
 * render). Never throws: no session, an auth error or a non-admin all read
 * as `false`. Resolved server-side in the (dashboard) layout so the sidebar
 * arrives with the right nav instead of waiting on a client fetch. Not a
 * security gate — SuperAdmin routes still call `requirePlatformAdmin`.
 */
export async function getIsPlatformAdmin(): Promise<boolean> {
  try {
    await requirePlatformAdmin()
    return true
  } catch {
    return false
  }
}

export interface RecordPlatformAdminActionArgs {
  actorUserId: string
  action: string
  targetAccountId?: string | null
  detail?: unknown
}

/**
 * Append-only audit trail for what a SuperAdmin did to a customer
 * account. Best-effort by design (like every other audit-style write
 * in this codebase) — a logging failure must never undo or block the
 * real action it's describing.
 */
export async function recordPlatformAdminAction(args: RecordPlatformAdminActionArgs): Promise<void> {
  const { error } = await supabaseAdmin().from('platform_admin_actions').insert({
    actor_user_id: args.actorUserId,
    action: args.action,
    target_account_id: args.targetAccountId ?? null,
    detail: args.detail ?? null,
  })
  if (error) {
    console.error('[platform-admin] failed to record action:', args.action, error)
  }
}
