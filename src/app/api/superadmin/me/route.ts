import { NextResponse } from 'next/server'
import { requirePlatformAdmin } from '@/lib/auth/platform-admin'

/**
 * GET /api/superadmin/me
 *
 * Used by the UI to decide whether to show the SuperAdmin nav entry at
 * all — never a 403, just a boolean, since a "not authorized" answer
 * here is an ordinary, expected result for almost every signed-in
 * user, not an error condition.
 */
export async function GET() {
  try {
    await requirePlatformAdmin()
    return NextResponse.json({ isPlatformAdmin: true })
  } catch {
    return NextResponse.json({ isPlatformAdmin: false })
  }
}
