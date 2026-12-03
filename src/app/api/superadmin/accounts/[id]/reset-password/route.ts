import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin, recordPlatformAdminAction } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { createClient } from '@/lib/supabase/server'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/superadmin/accounts/[id]/reset-password  (platform admin only)
 *
 * Sends Supabase's own hosted password-recovery email to the
 * account's OWNER (same mechanism as the self-service
 * forgot-password page — nobody at Solmit ever sees or handles the
 * client's new password). A multi-member account only ever resets
 * the owner; resetting a specific non-owner member isn't supported
 * here — add it as its own endpoint if that's ever needed.
 */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = await requirePlatformAdmin()
    const { id } = await context.params
    const db = supabaseAdmin()

    const { data: account } = await db
      .from('accounts')
      .select('id, owner_user_id')
      .eq('id', id)
      .maybeSingle()
    if (!account) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }

    const { data: ownerProfile } = await db
      .from('profiles')
      .select('email')
      .eq('user_id', account.owner_user_id)
      .maybeSingle()
    if (!ownerProfile?.email) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }

    const supabase = await createClient()
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? ''
    const { error } = await supabase.auth.resetPasswordForEmail(ownerProfile.email, {
      redirectTo: `${siteUrl}/auth/callback?next=${encodeURIComponent('/reset-password')}`,
    })

    if (error) {
      console.error('[superadmin reset-password] resetPasswordForEmail failed:', error)
      return NextResponse.json({ error: t('superAdmin.resetPasswordFailed') }, { status: 502 })
    }

    await recordPlatformAdminAction({
      actorUserId: userId,
      action: 'reset_password',
      targetAccountId: id,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin reset-password POST:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
