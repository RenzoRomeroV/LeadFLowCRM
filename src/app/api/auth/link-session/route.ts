// POST /api/auth/link-session — redeem a one-time login link hash
// (Super Admin "Entrar a la cuenta") into a cookie session. Same check as
// /auth/callback's token_hash branch, but the hash arrives in a POST body
// (it travelled in the URL fragment) so it never lands in access logs.

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { token_hash?: unknown } | null
  const tokenHash = typeof body?.token_hash === 'string' ? body.token_hash : ''
  if (!/^[A-Za-z0-9_-]{8,256}$/.test(tokenHash)) {
    return NextResponse.json({ error: 'invalid_token' }, { status: 400 })
  }
  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({ type: 'email', token_hash: tokenHash })
  if (error) return NextResponse.json({ error: 'invalid_token' }, { status: 401 })
  return NextResponse.json({ ok: true })
}
