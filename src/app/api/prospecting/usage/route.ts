import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { monthlyPageCap, monthlyPagesUsed, requireProspecting } from '@/lib/prospecting/access'

/** GET /api/prospecting/usage — Google searches used this month vs the cap. */
export async function GET() {
  try {
    const ctx = await requireProspecting('viewer')
    const pagesUsed = await monthlyPagesUsed(supabaseAdmin(), ctx.accountId, new Date())
    return NextResponse.json({
      pagesUsed,
      pagesCap: monthlyPageCap(),
      configured: Boolean(process.env.GOOGLE_PLACES_API_KEY),
    })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting usage:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
