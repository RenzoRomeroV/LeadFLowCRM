import { requireRole } from '@/lib/auth/account'
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit'
import { decrypt } from '@/lib/whatsapp/encryption'

export type ProfileContext =
  | { kind: 'rate_limited' }
  | { kind: 'not_connected' }
  | { kind: 'bad_token' }
  | { kind: 'ok'; phoneNumberId: string; accessToken: string }

/**
 * Admin guard + the account's WhatsApp credentials for the profile routes.
 * Throws Unauthorized/ForbiddenError (callers map with toErrorResponse).
 */
export async function loadProfileContext(): Promise<ProfileContext> {
  const { supabase, accountId, userId } = await requireRole('admin')

  const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
  if (!limit.success) return { kind: 'rate_limited' }

  const { data: config } = await supabase
    .from('whatsapp_config')
    .select('phone_number_id, access_token')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!config?.phone_number_id || !config.access_token) return { kind: 'not_connected' }

  try {
    return {
      kind: 'ok',
      phoneNumberId: config.phone_number_id as string,
      accessToken: decrypt(config.access_token as string),
    }
  } catch {
    return { kind: 'bad_token' }
  }
}
