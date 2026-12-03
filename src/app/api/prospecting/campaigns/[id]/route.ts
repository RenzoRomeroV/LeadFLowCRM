import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireProspecting } from '@/lib/prospecting/access'

const STATUS_BY_ACTION = { start: 'running', pause: 'paused', finish: 'finished' } as const

/** PATCH /api/prospecting/campaigns/[id] — start, pause or finish a campaign. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireProspecting('admin')
    const { id } = await params
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const action = body?.action as keyof typeof STATUS_BY_ACTION
    const status = STATUS_BY_ACTION[action]
    if (!status) return NextResponse.json({ error: 'invalid_input' }, { status: 400 })

    const admin = supabaseAdmin()
    if (action === 'start') {
      // The drip sender needs the account's pacing row (defaults: 5 min, 30/day).
      const { error } = await admin
        .from('prospecting_settings')
        .upsert({ account_id: ctx.accountId }, { onConflict: 'account_id', ignoreDuplicates: true })
      if (error) throw new Error(error.message)
    }
    const { data, error } = await admin
      .from('prospect_campaigns')
      .update({ status })
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .select('id')
    if (error) throw new Error(error.message)
    if (!data || (data as unknown[]).length === 0) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    return NextResponse.json({ ok: true, status })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting campaign PATCH:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
