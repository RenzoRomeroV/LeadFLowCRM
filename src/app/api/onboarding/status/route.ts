import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { buildChecklist } from '@/lib/onboarding/checklist'
import { getOnboardingState } from '@/lib/onboarding/state'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** GET /api/onboarding/status — admin-only "Primeros pasos" checklist. */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { state, prefs } = await getOnboardingState(supabase, accountId)
    return NextResponse.json({ checklist: buildChecklist(state, prefs) })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in onboarding status GET:', error)
    return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
  }
}
