import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireProspecting } from '@/lib/prospecting/access'

/** GET /api/prospecting/search/[id] — progress of a background search. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireProspecting('viewer')
    const { id } = await params
    const { data } = await supabaseAdmin()
      .from('prospect_searches')
      .select('id, status, combos, next_index, found_count, new_whatsapp, new_calls, existing_contacts, opted_out, duplicates, pages_fetched, error')
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .maybeSingle()
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const j = data as Record<string, unknown>
    return NextResponse.json({
      id: j.id,
      status: j.status,
      total: Array.isArray(j.combos) ? j.combos.length : 0,
      done: j.next_index,
      found: j.found_count,
      whatsapp: j.new_whatsapp,
      calls: j.new_calls,
      existingContacts: j.existing_contacts,
      optedOut: j.opted_out,
      duplicates: j.duplicates,
      pagesFetched: j.pages_fetched,
      error: j.error ?? null,
    })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting search status:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
