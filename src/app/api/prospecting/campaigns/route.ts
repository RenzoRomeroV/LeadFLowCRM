import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireProspecting } from '@/lib/prospecting/access'
import { validateCampaignTemplate } from '@/lib/prospecting/template-params'

/** GET /api/prospecting/campaigns — campaigns with prospect counts per status. */
export async function GET() {
  try {
    const ctx = await requireProspecting('viewer')
    const admin = supabaseAdmin()
    const [{ data: campaigns }, { data: rows }] = await Promise.all([
      admin
        .from('prospect_campaigns')
        .select('id, name, template_name, template_language, offer, status, last_sent_at, created_at')
        .eq('account_id', ctx.accountId)
        .order('created_at', { ascending: false }),
      admin.from('prospects').select('campaign_id, status').eq('account_id', ctx.accountId).not('campaign_id', 'is', null),
    ])
    const counts = new Map<string, Record<string, number>>()
    for (const r of (rows ?? []) as { campaign_id: string; status: string }[]) {
      const c = counts.get(r.campaign_id) ?? {}
      c[r.status] = (c[r.status] ?? 0) + 1
      counts.set(r.campaign_id, c)
    }
    return NextResponse.json({
      campaigns: ((campaigns ?? []) as { id: string }[]).map((c) => ({ ...c, counts: counts.get(c.id) ?? {} })),
    })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting campaigns GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * POST /api/prospecting/campaigns — a draft campaign: which approved
 * template goes to which offer's approved prospects. The template must be
 * an approved MARKETING one with "Sí" / "No" quick replies.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireProspecting('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const templateName = typeof body?.template_name === 'string' ? body.template_name.trim() : ''
    const offer = body?.offer
    if (name.length < 2 || name.length > 80 || !templateName || (offer !== 'web' && offer !== 'automation')) {
      return NextResponse.json({ error: 'invalid_input' }, { status: 400 })
    }

    const admin = supabaseAdmin()
    const { data: template } = await admin
      .from('message_templates')
      .select('name, language, status, category, body_text, buttons')
      .eq('account_id', ctx.accountId)
      .eq('name', templateName)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!template) return NextResponse.json({ error: 'template_not_found' }, { status: 404 })
    const t = template as { language: string; status: string; category: string; body_text: string; buttons: { type: string }[] | null }
    const check = validateCampaignTemplate(t)
    if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 422 })

    const { data, error } = await admin
      .from('prospect_campaigns')
      .insert({
        account_id: ctx.accountId,
        name,
        template_name: templateName,
        template_language: t.language,
        offer,
        status: 'draft',
        created_by: ctx.userId,
      })
      .select('id, status')
      .single()
    if (error || !data) throw new Error(error?.message || 'insert failed')
    return NextResponse.json({ campaign: data }, { status: 201 })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting campaigns POST:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
