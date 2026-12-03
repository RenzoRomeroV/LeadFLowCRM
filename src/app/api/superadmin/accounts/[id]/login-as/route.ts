import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { requirePlatformAdmin, recordPlatformAdminAction } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/superadmin/accounts/[id]/login-as  (platform admin only)
 *
 * "Entrar a la cuenta": returns a one-time link that opens a session as
 * the account's OWNER, to check their setup the way they see it. The
 * owner's password is never read or changed; the link is a Supabase
 * magic-link hash (single use, short-lived, nothing is emailed) carried in
 * the URL fragment so it never lands in access logs. Audited as `login_as`.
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
    if (!account?.owner_user_id) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }

    const { data: owner, error: ownerError } = await db.auth.admin.getUserById(account.owner_user_id as string)
    const email = owner?.user?.email
    if (ownerError || !email) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }

    const { data: link, error } = await db.auth.admin.generateLink({ type: 'magiclink', email })
    const hash = link?.properties?.hashed_token
    if (error || !hash) {
      console.error('[superadmin login-as] generateLink failed:', error)
      return NextResponse.json({ error: t('superAdmin.loginAsFailed') }, { status: 502 })
    }

    await recordPlatformAdminAction({ actorUserId: userId, action: 'login_as', targetAccountId: id })
    return NextResponse.json({ url: `/impersonate#link=${encodeURIComponent(hash)}`, email })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin login-as POST:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
