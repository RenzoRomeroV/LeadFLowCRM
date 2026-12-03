import type { SupabaseClient } from '@supabase/supabase-js'
import type { OnboardingPrefs, OnboardingState } from './checklist'

/**
 * Builds the onboarding facts from real account data. A failing query
 * degrades that fact to "not done" and never throws.
 */
export async function getOnboardingState(
  supabase: SupabaseClient,
  accountId: string,
): Promise<{ state: OnboardingState; prefs: OnboardingPrefs }> {
  const head = { count: 'exact' as const, head: true }

  async function count(label: string, query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
    try {
      const { count: n, error } = await query
      if (error) {
        console.warn(`[onboarding] query failed: ${label}`)
        return 0
      }
      return n ?? 0
    } catch {
      console.warn(`[onboarding] query failed: ${label}`)
      return 0
    }
  }

  const social = (platform: string) =>
    supabase.from('social_accounts').select('id', head).eq('account_id', accountId).eq('platform', platform).limit(1)

  const [
    whatsapp,
    approved,
    delivered,
    calendar,
    facebook,
    instagram,
    ai,
    posts,
    members,
    prefsRow,
  ] = await Promise.all([
    count('whatsapp_config', supabase.from('whatsapp_config').select('id', head).eq('account_id', accountId).eq('status', 'connected').limit(1)),
    count('message_templates', supabase.from('message_templates').select('id', head).eq('account_id', accountId).eq('status', 'APPROVED').limit(1)),
    // Plain select + limit(1) so the DB stops at the first row; a head/count
    // query would count the whole filtered set on every tab focus.
    (async (): Promise<number> => {
      try {
        const { data, error } = await supabase
          .from('messages')
          .select('id, conversations!inner(account_id)')
          .eq('content_type', 'template')
          .in('status', ['delivered', 'read'])
          .eq('conversations.account_id', accountId)
          .limit(1)
        if (error) {
          console.warn('[onboarding] query failed: messages')
          return 0
        }
        return data?.length ?? 0
      } catch {
        console.warn('[onboarding] query failed: messages')
        return 0
      }
    })(),
    count('google_calendar_accounts', supabase.from('google_calendar_accounts').select('id', head).eq('account_id', accountId).eq('active', true).limit(1)),
    count('social_accounts:facebook', social('facebook')),
    count('social_accounts:instagram', social('instagram')),
    count('ai_configs', supabase.from('ai_configs').select('id', head).eq('account_id', accountId).eq('is_active', true).eq('auto_reply_enabled', true).limit(1)),
    count('social_posts', supabase.from('social_posts').select('id', head).eq('account_id', accountId).limit(1)),
    count('profiles', supabase.from('profiles').select('id', head).eq('account_id', accountId)),
    (async () => {
      try {
        const { data, error } = await supabase
          .from('accounts')
          .select('onboarding_dismissed, onboarding_confirmed')
          .eq('id', accountId)
          .maybeSingle()
        if (error) {
          console.warn('[onboarding] query failed: accounts')
          return null
        }
        return data as { onboarding_dismissed: string[] | null; onboarding_confirmed: string[] | null } | null
      } catch {
        console.warn('[onboarding] query failed: accounts')
        return null
      }
    })(),
  ])

  return {
    state: {
      whatsappConnected: whatsapp > 0,
      hasApprovedTemplate: approved > 0,
      templateDelivered: delivered > 0,
      googleCalendarActive: calendar > 0,
      facebookConnected: facebook > 0,
      instagramConnected: instagram > 0,
      aiAutoReplyOn: ai > 0,
      hasSocialPost: posts > 0,
      memberCount: Math.max(1, members),
    },
    prefs: {
      dismissed: prefsRow?.onboarding_dismissed ?? [],
      confirmed: prefsRow?.onboarding_confirmed ?? [],
    },
  }
}
