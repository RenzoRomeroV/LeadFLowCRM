import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin, recordPlatformAdminAction } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

interface AccountRow {
  id: string
  name: string
  owner_user_id: string
  created_at: string
  suspended_at: string | null
  deleted_at: string | null
  monthly_fee_pen: number
  mfa_required: boolean
}

interface ProfileRow {
  user_id: string
  full_name: string | null
  email: string
  account_role: string
}

/**
 * GET /api/superadmin/accounts/[id]  (platform admin only)
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requirePlatformAdmin()
    const { id } = await context.params
    const db = supabaseAdmin()

    const { data: account } = await db
      .from('accounts')
      .select('id, name, owner_user_id, created_at, suspended_at, deleted_at, monthly_fee_pen, mfa_required')
      .eq('id', id)
      .maybeSingle()

    if (!account) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }
    const row = account as AccountRow

    const { data: members } = await db
      .from('profiles')
      .select('user_id, full_name, email, account_role')
      .eq('account_id', id)

    return NextResponse.json({
      account: {
        id: row.id,
        name: row.name,
        createdAt: row.created_at,
        suspendedAt: row.suspended_at,
        deletedAt: row.deleted_at,
        monthlyFeePen: row.monthly_fee_pen,
        mfaRequired: row.mfa_required,
      },
      members: ((members ?? []) as ProfileRow[]).map((m) => ({
        userId: m.user_id,
        fullName: m.full_name,
        email: m.email,
        role: m.account_role,
      })),
    })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/accounts/[id] GET:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

interface PatchBody {
  name?: unknown
  suspended?: unknown
  deleted?: unknown
  monthly_fee_pen?: unknown
  require_mfa?: unknown
}

/**
 * PATCH /api/superadmin/accounts/[id]  (platform admin only)
 * Body: { name?, suspended?: boolean, deleted?: boolean } — every
 * provided field is applied; every applied change is recorded to
 * platform_admin_actions.
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = await requirePlatformAdmin()
    const { id } = await context.params

    const rawBody = await request.json().catch(() => null)
    const body: PatchBody | null = rawBody && typeof rawBody === 'object' ? rawBody : null

    const update: Record<string, unknown> = {}
    if (body && typeof body.name === 'string' && body.name.trim()) {
      update.name = body.name.trim()
    }
    if (body && typeof body.suspended === 'boolean') {
      update.suspended_at = body.suspended ? new Date().toISOString() : null
    }
    if (body && typeof body.deleted === 'boolean') {
      update.deleted_at = body.deleted ? new Date().toISOString() : null
    }
    if (body && typeof body.monthly_fee_pen === 'number') {
      if (!(body.monthly_fee_pen > 0)) {
        return NextResponse.json({ error: t('superAdmin.monthlyFeeInvalid') }, { status: 400 })
      }
      update.monthly_fee_pen = body.monthly_fee_pen
    }
    if (body && typeof body.require_mfa === 'boolean') {
      update.mfa_required = body.require_mfa
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: t('superAdmin.noFieldsToUpdate') }, { status: 400 })
    }

    const db = supabaseAdmin()
    const { data, error } = await db
      .from('accounts')
      .update(update)
      .eq('id', id)
      .select('id, name, suspended_at, deleted_at, monthly_fee_pen, mfa_required')
      .single()

    if (error || !data) {
      console.error('[superadmin/accounts/[id] PATCH] update error:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    await recordPlatformAdminAction({
      actorUserId: userId,
      action: 'update_account',
      targetAccountId: id,
      detail: update,
    })

    return NextResponse.json({
      account: {
        id: data.id,
        name: data.name,
        suspendedAt: data.suspended_at,
        deletedAt: data.deleted_at,
        monthlyFeePen: data.monthly_fee_pen,
        mfaRequired: data.mfa_required,
      },
    })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/accounts/[id] PATCH:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
