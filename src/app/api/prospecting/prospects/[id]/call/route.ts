import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { resolveAuditUserId } from '@/lib/api/v1/contacts'
import { ensureDealForInbound } from '@/lib/pipelines/auto-deal'
import { requireProspecting } from '@/lib/prospecting/access'
import { PROSPECT_TAG, optOutProspect, tagContact } from '@/lib/prospecting/opt-out'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'

const OUTCOMES = ['no_answer', 'interested', 'not_interested', 'call_back'] as const
type Outcome = (typeof OUTCOMES)[number]

/**
 * POST /api/prospecting/prospects/[id]/call — the advisor records a call.
 * "Interesado" turns the business into a CRM contact (tag Prospección) with
 * a deal in the pipeline; "No interesado" is final (opt-out).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireProspecting('agent')
    const { id } = await params
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const outcome = body?.outcome as Outcome
    const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 1000) : null
    const callBackAt = typeof body?.callBackAt === 'string' && !Number.isNaN(Date.parse(body.callBackAt)) ? body.callBackAt : null
    if (!OUTCOMES.includes(outcome) || (outcome === 'call_back' && !callBackAt)) {
      return NextResponse.json({ error: 'invalid_input' }, { status: 400 })
    }

    const admin = supabaseAdmin()
    const { data: prospect } = await admin
      .from('prospects')
      .select('id, name, phone_e164, phone_normalized, contact_id')
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .maybeSingle()
    if (!prospect) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const p = prospect as { id: string; name: string; phone_e164: string | null; phone_normalized: string | null; contact_id: string | null }

    const now = new Date().toISOString()
    const patch: Record<string, unknown> = {
      call_status: outcome,
      call_notes: notes,
      call_back_at: outcome === 'call_back' ? callBackAt : null,
      called_by: ctx.userId,
      called_at: now,
      updated_at: now,
    }
    let contactId = p.contact_id

    if (outcome === 'interested') {
      if (!p.phone_e164) return NextResponse.json({ error: 'no_phone' }, { status: 422 })
      const resolved = await resolveConversationByPhone(admin, ctx.accountId, p.phone_e164, p.name)
      contactId = resolved.contactId
      await tagContact(admin, { accountId: ctx.accountId, contactId, userId: ctx.userId, tagName: PROSPECT_TAG })
      await ensureDealForInbound(admin, {
        accountId: ctx.accountId,
        contactId,
        conversationId: resolved.conversationId,
        contactName: p.name,
        contactPhone: p.phone_e164,
        ownerUserId: await resolveAuditUserId(admin, ctx.accountId),
      })
      Object.assign(patch, { status: 'interested', contact_id: contactId, conversation_id: resolved.conversationId, responded_at: now })
    }
    if (outcome === 'not_interested') {
      await optOutProspect(admin, {
        accountId: ctx.accountId,
        phoneNormalized: p.phone_normalized,
        contactId,
        reason: 'call',
        userId: ctx.userId,
      })
      Object.assign(patch, { status: 'not_interested', responded_at: now })
    }

    const { error } = await admin.from('prospects').update(patch).eq('account_id', ctx.accountId).eq('id', id)
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, contactId })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting call outcome:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
