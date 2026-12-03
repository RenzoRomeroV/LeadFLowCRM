import { randomBytes } from 'node:crypto'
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

interface AccountRow {
  id: string
  name: string
  owner_user_id: string
  created_at: string
  suspended_at: string | null
  deleted_at: string | null
}

/**
 * GET /api/superadmin/accounts  (platform admin only)
 *
 * Lists every customer account, cross-tenant — only reachable through
 * the service-role client, gated by requirePlatformAdmin(). Never a
 * session-scoped client (there is no RLS policy that would let one see
 * another account anyway).
 */
export async function GET() {
  try {
    await requirePlatformAdmin()

    const db = supabaseAdmin()
    const { data: accounts, error } = await db
      .from('accounts')
      .select('id, name, owner_user_id, created_at, suspended_at, deleted_at')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('[superadmin/accounts GET] list error:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    const rows = (accounts ?? []) as AccountRow[]
    const accountIds = rows.map((a) => a.id)

    const { data: profiles } = accountIds.length
      ? await db.from('profiles').select('account_id, user_id, email').in('account_id', accountIds)
      : { data: [] as { account_id: string; user_id: string; email: string }[] }

    const profilesByAccount = new Map<string, { user_id: string; email: string }[]>()
    for (const p of profiles ?? []) {
      const list = profilesByAccount.get(p.account_id) ?? []
      list.push({ user_id: p.user_id, email: p.email })
      profilesByAccount.set(p.account_id, list)
    }

    const result = rows.map((a) => {
      const members = profilesByAccount.get(a.id) ?? []
      const owner = members.find((m) => m.user_id === a.owner_user_id)
      return {
        id: a.id,
        name: a.name,
        ownerEmail: owner?.email ?? null,
        memberCount: members.length,
        createdAt: a.created_at,
        suspendedAt: a.suspended_at,
        deletedAt: a.deleted_at,
      }
    })

    return NextResponse.json({ accounts: result })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/accounts GET:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

interface CreateAccountBody {
  name?: unknown
  ownerEmail?: unknown
}

/**
 * POST /api/superadmin/accounts  (platform admin only)
 *
 * Creates a brand-new client account on the owner's behalf — the one
 * gap self-service signup doesn't cover. Confirmed with the user: the
 * new owner gets a one-time-shown temp password (same shape as the old
 * LeadFlow Back Office) that the SuperAdmin relays themselves, and the
 * new account is born with mfa_required = true so the owner is forced
 * through /mfa/enroll on first login.
 */
export async function POST(request: Request) {
  try {
    const { userId } = await requirePlatformAdmin()

    const body = (await request.json().catch(() => null)) as CreateAccountBody | null
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const ownerEmail = typeof body?.ownerEmail === 'string' ? body.ownerEmail.trim() : ''

    if (!name) {
      return NextResponse.json({ error: t('superAdmin.createAccountNameRequired') }, { status: 400 })
    }
    if (!EMAIL_RE.test(ownerEmail)) {
      return NextResponse.json({ error: t('superAdmin.createAccountEmailInvalid') }, { status: 400 })
    }

    const tempPassword = randomBytes(18).toString('base64url')
    const db = supabaseAdmin()

    const { data: created, error: createErr } = await db.auth.admin.createUser({
      email: ownerEmail,
      password: tempPassword,
      email_confirm: true,
    })
    if (createErr || !created?.user) {
      console.error('[superadmin/accounts POST] createUser failed:', createErr)
      return NextResponse.json({ error: t('superAdmin.createAccountFailed') }, { status: 409 })
    }

    // The signup trigger (migration 017) creates the account + profile
    // synchronously inside the same INSERT on auth.users.
    const { data: accountRow } = await db
      .from('accounts')
      .select('id')
      .eq('owner_user_id', created.user.id)
      .maybeSingle()
    if (!accountRow) {
      console.error('[superadmin/accounts POST] signup trigger did not produce an account row')
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    await db.from('accounts').update({ name, mfa_required: true }).eq('id', accountRow.id)

    await recordPlatformAdminAction({
      actorUserId: userId,
      action: 'create_account',
      targetAccountId: accountRow.id,
      detail: { name, ownerEmail },
    })

    return NextResponse.json({
      accountId: accountRow.id,
      name,
      ownerEmail,
      tempPassword,
    })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/accounts POST:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
