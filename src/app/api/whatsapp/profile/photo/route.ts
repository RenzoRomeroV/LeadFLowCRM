import { NextResponse } from 'next/server'
import { toErrorResponse } from '@/lib/auth/account'
import {
  getBusinessProfile,
  updateBusinessProfile,
  uploadResumableMedia,
} from '@/lib/whatsapp/meta-api'
import { mapMetaProfileError } from '@/lib/whatsapp/business-profile'
import { loadProfileContext } from '@/lib/whatsapp/profile-context'

const MAX_BYTES = 5 * 1024 * 1024

function sniffMime(b: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length > 7 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return 'image/png'
  }
  return null
}

/** POST /api/whatsapp/profile/photo — multipart `file` (JPG/PNG, max 5 MB). Admin only. */
export async function POST(request: Request) {
  try {
    const ctx = await loadProfileContext()
    if (ctx.kind === 'rate_limited') {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
    }
    if (ctx.kind === 'not_connected') {
      return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    }
    if (ctx.kind === 'bad_token') {
      return NextResponse.json({ error: 'meta_token' }, { status: 400 })
    }

    const appId = process.env.META_APP_ID?.trim()
    if (!appId) {
      return NextResponse.json({ error: 'app_not_configured' }, { status: 503 })
    }

    const declared = Number(request.headers.get('content-length') ?? 0)
    if (declared > MAX_BYTES + 64 * 1024) {
      return NextResponse.json({ error: 'photo_too_large' }, { status: 413 })
    }

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'photo_missing' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'photo_too_large' }, { status: 413 })
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const mimeType = sniffMime(bytes)
    if (!mimeType) {
      return NextResponse.json({ error: 'photo_type' }, { status: 400 })
    }

    const { phoneNumberId, accessToken } = ctx
    try {
      const { handle } = await uploadResumableMedia({
        appId,
        accessToken,
        fileName: mimeType === 'image/png' ? 'profile.png' : 'profile.jpg',
        mimeType,
        bytes,
      })
      await updateBusinessProfile({
        phoneNumberId,
        accessToken,
        payload: { profile_picture_handle: handle },
      })
      const profile = await getBusinessProfile({ phoneNumberId, accessToken })
      return NextResponse.json({ connected: true, profile })
    } catch (err) {
      const info = mapMetaProfileError(err)
      return NextResponse.json(
        { error: info.code, ...(info.message ? { message: info.message } : {}) },
        { status: info.status },
      )
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
