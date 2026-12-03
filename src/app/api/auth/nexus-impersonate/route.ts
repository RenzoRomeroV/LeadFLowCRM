// POST /api/auth/nexus-impersonate — "Entrar como" from Nexus (Super Admin).
// Body: { token } (taken from the /impersonate#token=… fragment). The token
// is redeemed with the LeadFlow backend that Nexus issued it from (one-time,
// 5-minute TTL, audited there); on success the browser gets a normal CRM
// session for that same user. See src/lib/auth/nexus-session.ts.

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { redeemNexusToken } from '@/lib/auth/nexus-impersonation'
import { startNexusSession } from '@/lib/auth/nexus-session'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null
  const token = typeof body?.token === 'string' ? body.token : ''
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null
  const supabase = await createClient()

  const result = await startNexusSession(token, {
    redeem: (t) => redeemNexusToken(t, { legacyBase: process.env.LEADFLOW_LEGACY_API_URL ?? '' }),
    getUser: async (id) => {
      const { data, error } = await supabaseAdmin().auth.admin.getUserById(id)
      if (error || !data?.user) return null
      return { id: data.user.id, email: data.user.email ?? null }
    },
    magicLinkHash: async (email) => {
      const { data, error } = await supabaseAdmin().auth.admin.generateLink({ type: 'magiclink', email })
      return error ? null : (data?.properties?.hashed_token ?? null)
    },
    verifyHash: async (tokenHash) => {
      const { error } = await supabase.auth.verifyOtp({ type: 'email', token_hash: tokenHash })
      return !error
    },
    audit: (entry) => console.info('[nexus-impersonate]', JSON.stringify({ ...entry, ip })),
  })
  return NextResponse.json(result.body, { status: result.status })
}
