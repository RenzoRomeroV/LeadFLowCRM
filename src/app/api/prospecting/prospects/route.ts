import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireProspecting } from '@/lib/prospecting/access'

const ACTIONS = ['approve', 'discard', 'to_calls', 'to_whatsapp', 'set_offer'] as const
type Action = (typeof ACTIONS)[number]

/** Statuses a review action may change (never something already sent). */
const REVIEWABLE = ['new', 'approved', 'discarded']

/**
 * PATCH /api/prospecting/prospects — bulk review from the WhatsApp / calls
 * lists: approve, discard, move between lists, change the offer.
 */
export async function PATCH(request: Request) {
  try {
    const ctx = await requireProspecting('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const ids = Array.isArray(body?.ids) ? body!.ids.filter((x): x is string => typeof x === 'string') : []
    const action = body?.action as Action
    if (ids.length < 1 || ids.length > 200 || !ACTIONS.includes(action)) {
      return NextResponse.json({ error: 'invalid_input' }, { status: 400 })
    }
    if (action === 'set_offer' && body?.offer !== 'web' && body?.offer !== 'automation') {
      return NextResponse.json({ error: 'invalid_input' }, { status: 400 })
    }

    const now = new Date().toISOString()
    const q = supabaseAdmin().from('prospects')
    let query
    switch (action) {
      case 'approve':
        // "failed" too: a send that failed (e.g. while a template was
        // paused) can be retried once fixed.
        query = q.update({ status: 'approved', error: null, updated_at: now }).in('status', ['new', 'discarded', 'failed'])
        break
      case 'discard':
        query = q.update({ status: 'discarded', updated_at: now }).in('status', ['new', 'approved'])
        break
      case 'to_calls':
        query = q
          .update({ route: 'calls', call_status: 'pending', status: 'new', updated_at: now })
          .in('status', REVIEWABLE)
        break
      case 'to_whatsapp':
        query = q
          .update({ route: 'whatsapp', status: 'new', updated_at: now })
          .eq('phone_kind', 'mobile')
          .in('status', REVIEWABLE)
        break
      case 'set_offer':
        query = q.update({ offer: body!.offer, updated_at: now }).in('status', REVIEWABLE)
        break
    }
    const { data, error } = await query!.eq('account_id', ctx.accountId).in('id', ids).select('id')
    if (error) throw new Error(error.message)
    return NextResponse.json({ updated: (data ?? []).length })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting PATCH:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
