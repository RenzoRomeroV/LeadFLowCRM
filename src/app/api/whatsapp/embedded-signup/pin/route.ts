import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { registerPhoneNumber } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'
import { metaFailureResult } from '@/lib/whatsapp/save-connection'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const LOG_TAG = 'whatsapp/embedded-signup'

/**
 * POST /api/whatsapp/embedded-signup/pin
 *
 * Finishes registering a number connected via Embedded Signup that already
 * had a two-step-verification PIN (the save answered `pin_required`).
 * Request `{ pin }`; the number and token come from the saved row — the
 * token is never accepted from the browser and never logged.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => ({}))
    const pin = (body as { pin?: unknown } | null)?.pin
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) {
      return NextResponse.json({ error: t('whatsappConfig.pinDigits') }, { status: 400 })
    }

    const { data: config, error: configError } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, waba_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (configError) {
      console.error('[whatsapp/embedded-signup/pin] Error fetching whatsapp_config:', configError)
      return NextResponse.json({ error: t('whatsappConfig.fetchFailed') }, { status: 500 })
    }
    if (!config) {
      return NextResponse.json({ error: t('whatsappConfig.noConfig') }, { status: 404 })
    }

    let accessToken: string
    try {
      accessToken = decrypt(config.access_token)
    } catch {
      // Never log the error object: it must not carry token material.
      console.error('[whatsapp/embedded-signup/pin] Token decryption failed')
      return NextResponse.json({ error: t('whatsappConfig.tokenCorrupted') }, { status: 500 })
    }

    try {
      await registerPhoneNumber({
        phoneNumberId: config.phone_number_id,
        accessToken,
        pin,
      })
    } catch (err) {
      const r = metaFailureResult(
        err,
        'register',
        { phoneNumberId: config.phone_number_id, wabaId: config.waba_id },
        LOG_TAG,
      )
      return NextResponse.json(r.body, { status: r.status })
    }

    const now = new Date().toISOString()
    const { error: updateError } = await supabase
      .from('whatsapp_config')
      .update({
        status: 'connected',
        registered_at: now,
        connected_at: now,
        last_registration_error: null,
        updated_at: now,
      })
      .eq('account_id', accountId)

    if (updateError) {
      console.error('[whatsapp/embedded-signup/pin] Error updating whatsapp_config:', updateError)
      return NextResponse.json({ error: t('whatsappConfig.updateFailed') }, { status: 500 })
    }

    return NextResponse.json({ success: true, registered: true })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('[whatsapp/embedded-signup/pin] Unexpected error')
    return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
  }
}
