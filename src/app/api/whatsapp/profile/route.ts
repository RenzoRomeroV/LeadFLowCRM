import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import {
  getBusinessProfile,
  getVerifiedName,
  updateBusinessProfile,
} from '@/lib/whatsapp/meta-api'
import {
  buildMetaProfilePayload,
  mapMetaProfileError,
  validateProfileUpdate,
} from '@/lib/whatsapp/business-profile'
import { loadProfileContext, type ProfileContext } from '@/lib/whatsapp/profile-context'

function failure(err: unknown) {
  const info = mapMetaProfileError(err)
  return NextResponse.json(
    { error: info.code, ...(info.message ? { message: info.message } : {}) },
    { status: info.status },
  )
}

/** Maps a non-ok context state to its response. */
function guard(ctx: Exclude<ProfileContext, { kind: 'ok' }>, forWrite: boolean) {
  if (ctx.kind === 'rate_limited') {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  }
  if (ctx.kind === 'not_connected') {
    return forWrite
      ? NextResponse.json({ error: 'not_connected' }, { status: 400 })
      : NextResponse.json({ connected: false })
  }
  return NextResponse.json({ error: 'meta_token' }, { status: 400 })
}

/** GET /api/whatsapp/profile — admin only. */
export async function GET() {
  try {
    const ctx = await loadProfileContext()
    if (ctx.kind !== 'ok') return guard(ctx, false)
    const { phoneNumberId, accessToken } = ctx
    try {
      const [profile, name] = await Promise.all([
        getBusinessProfile({ phoneNumberId, accessToken }),
        getVerifiedName({ phoneNumberId, accessToken }),
      ])
      return NextResponse.json({
        connected: true,
        profile,
        verifiedName: name.verifiedName,
        displayPhoneNumber: name.displayPhoneNumber,
      })
    } catch (err) {
      return failure(err)
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PUT /api/whatsapp/profile — admin only. */
export async function PUT(request: Request) {
  try {
    const ctx = await loadProfileContext()
    if (ctx.kind !== 'ok') return guard(ctx, true)

    const body = await request.json().catch(() => null)
    const parsed = validateProfileUpdate(body)
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 })
    }

    const { phoneNumberId, accessToken } = ctx
    try {
      await updateBusinessProfile({
        phoneNumberId,
        accessToken,
        payload: buildMetaProfilePayload(parsed.fields),
      })
      const profile = await getBusinessProfile({ phoneNumberId, accessToken })
      return NextResponse.json({ connected: true, profile })
    } catch (err) {
      return failure(err)
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
