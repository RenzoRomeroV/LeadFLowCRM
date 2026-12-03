import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { buildChecklist, isAllowedAction } from '@/lib/onboarding/checklist'
import { getOnboardingState } from '@/lib/onboarding/state'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

function withId(list: string[], id: string): string[] {
  return list.includes(id) ? list : [...list, id]
}

function withoutId(list: string[], id: string): string[] {
  return list.filter((x) => x !== id)
}

/** POST /api/onboarding/steps — "No lo uso" (dismiss/restore) and "Ya lo hice" (confirm/unconfirm). */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`onboarding:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: t('onboarding.invalidRequest') }, { status: 400 })
    }
    const { stepId, action } = (body ?? {}) as { stepId?: unknown; action?: unknown }
    if (typeof stepId !== 'string' || typeof action !== 'string') {
      return NextResponse.json({ error: t('onboarding.invalidRequest') }, { status: 400 })
    }
    if (!isAllowedAction(stepId, action)) {
      return NextResponse.json({ error: t('onboarding.actionNotAllowed') }, { status: 400 })
    }

    // Read the stored arrays directly: never derive writes from a fallback.
    const { data: row, error: readError } = await supabase
      .from('accounts')
      .select('onboarding_dismissed, onboarding_confirmed')
      .eq('id', accountId)
      .maybeSingle()
    if (readError || !row) {
      console.error('Error reading onboarding prefs:', readError)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
    const prefs = {
      dismissed: (row.onboarding_dismissed as string[] | null) ?? [],
      confirmed: (row.onboarding_confirmed as string[] | null) ?? [],
    }
    const { state } = await getOnboardingState(supabase, accountId)
    const newPrefs = { ...prefs }
    let column: 'onboarding_dismissed' | 'onboarding_confirmed'
    if (action === 'dismiss' || action === 'restore') {
      column = 'onboarding_dismissed'
      newPrefs.dismissed = action === 'dismiss' ? withId(prefs.dismissed, stepId) : withoutId(prefs.dismissed, stepId)
    } else {
      column = 'onboarding_confirmed'
      newPrefs.confirmed = action === 'confirm' ? withId(prefs.confirmed, stepId) : withoutId(prefs.confirmed, stepId)
    }

    const { error } = await supabase
      .from('accounts')
      .update({ [column]: column === 'onboarding_dismissed' ? newPrefs.dismissed : newPrefs.confirmed })
      .eq('id', accountId)
    if (error) {
      console.error('Error updating onboarding steps:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    return NextResponse.json({ checklist: buildChecklist(state, newPrefs) })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in onboarding steps POST:', error)
    return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
  }
}
