import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * A bot lead that carried the site's `visitor_id`/`session_id`: put the
 * lead and the person's name on the visitor (so every past and future
 * visit shows who it was) and the lead on the session where it happened.
 * If the visitor was never recorded (tracking blocked, beacon lost) the
 * updates simply match nothing. Never throws — the lead is already saved.
 */
export async function linkLeadToVisitor(
  db: SupabaseClient,
  link: { accountId: string; leadId: string; visitorId: string; sessionId: string | null; name: string },
): Promise<void> {
  try {
    const { error: visitorErr } = await db
      .from('site_visitors')
      .update({ lead_id: link.leadId, name: link.name })
      .eq('id', link.visitorId)
      .eq('account_id', link.accountId)
    if (visitorErr) console.warn('[site-tracking] could not link lead to visitor:', visitorErr.message)

    if (link.sessionId) {
      const { error: sessionErr } = await db
        .from('site_sessions')
        .update({ lead_id: link.leadId })
        .eq('id', link.sessionId)
        .eq('visitor_id', link.visitorId)
        .eq('account_id', link.accountId)
      if (sessionErr) console.warn('[site-tracking] could not link lead to session:', sessionErr.message)
    }
  } catch (err) {
    console.warn('[site-tracking] lead link failed:', err instanceof Error ? err.message : err)
  }
}
