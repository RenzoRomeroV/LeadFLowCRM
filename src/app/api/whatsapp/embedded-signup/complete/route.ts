import { NextResponse, type NextRequest } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import {
  discoverWabaIds,
  exchangeEmbeddedSignupCode,
  fetchWabaOwnerBusinessId,
  generateRegistrationPin,
  generateVerifyToken,
  pickPhoneNumber,
  pickWabaId,
} from '@/lib/whatsapp/embedded-signup'
import {
  PENDING_SESSION_COOKIE,
  PENDING_SESSION_MAX_AGE_S,
  openPendingSession,
  sealPendingSession,
} from '@/lib/whatsapp/embedded-signup-session'
import { listWabaPhoneNumbers, type WabaPhoneNumber } from '@/lib/whatsapp/meta-api'
import {
  metaFailureResult,
  saveWhatsAppConnection,
  supabaseAdmin,
} from '@/lib/whatsapp/save-connection'
import { parseAppSecrets } from '@/lib/whatsapp/webhook-signature'
import { getBaseUrl } from '@/lib/base-url'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const COOKIE_PATH = '/api/whatsapp/embedded-signup'

const LOG_TAG = 'whatsapp/embedded-signup'

type FailureReason =
  | 'no_waba'
  | 'multiple_wabas'
  | 'no_phone_number'
  | 'session_expired'
  | 'platform_portfolio'

const REASON_MESSAGE_KEY: Record<FailureReason, string> = {
  no_waba: 'whatsappConfig.embeddedNoWaba',
  multiple_wabas: 'whatsappConfig.embeddedMultipleWabas',
  no_phone_number: 'whatsappConfig.embeddedNoPhone',
  session_expired: 'whatsappConfig.embeddedSessionExpired',
  platform_portfolio: 'whatsappConfig.embeddedPlatformPortfolio',
}

/**
 * `listWabaPhoneNumbers` with its Meta failure already shaped as the
 * response to send (same `{ error, meta }` layer as everywhere else).
 */
async function listNumbersOrFail(
  wabaId: string,
  accessToken: string,
): Promise<{ ok: true; numbers: WabaPhoneNumber[] } | { ok: false; res: NextResponse }> {
  try {
    return { ok: true, numbers: await listWabaPhoneNumbers({ wabaId, accessToken }) }
  } catch (err) {
    const r = metaFailureResult(err, 'waba_phone_numbers', { wabaId }, LOG_TAG)
    return { ok: false, res: NextResponse.json(r.body, { status: r.status }) }
  }
}

function unprocessable(reason: FailureReason): NextResponse {
  return NextResponse.json({ error: t(REASON_MESSAGE_KEY[reason]), reason }, { status: 422 })
}

function asNonEmptyString(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null
}

function setPendingCookie(res: NextResponse, value: string, maxAge: number): NextResponse {
  res.cookies.set(PENDING_SESSION_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: COOKIE_PATH,
    maxAge,
  })
  return res
}

/**
 * The two Embedded Signup locks, in order. Both run on the first call
 * AND on the cookie-backed second call: the pending session does not
 * exempt from them (the WABA may have been claimed in between).
 * Returns a response to send, or null when the WABA may be connected.
 * The third lock (number claimed by another account) lives in
 * `saveWhatsAppConnection` and is not duplicated here.
 */
async function checkWabaLocks(
  wabaId: string,
  accessToken: string,
  accountId: string,
): Promise<NextResponse | null> {
  // 1. Platform portfolio: never connect a WABA that belongs to the
  //    platform's own Business portfolio. Skipped when the variable is
  //    unset (forks without a platform portfolio).
  const platformBusinessId = process.env.META_PLATFORM_BUSINESS_ID?.trim()
  if (platformBusinessId) {
    let ownerId: string | null
    try {
      ownerId = await fetchWabaOwnerBusinessId({ wabaId, accessToken })
    } catch (err) {
      const r = metaFailureResult(err, 'discover_waba', { wabaId }, LOG_TAG)
      return NextResponse.json(r.body, { status: r.status })
    }
    if (ownerId === platformBusinessId) return unprocessable('platform_portfolio')
  }

  // 2. WABA already used by ANOTHER CRM account. Only this endpoint
  //    checks it: the manual form allows shared WABAs on purpose
  //    (docs/multi-waba.md). Service role because RLS hides other
  //    accounts' rows from the session client.
  const { data: claimed, error: claimedError } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('account_id')
    .eq('waba_id', wabaId)
    .neq('account_id', accountId)
    // Several other accounts may share one WABA (manual multi-WABA
    // setups); without the limit `.maybeSingle()` errors (PGRST116).
    .limit(1)
    .maybeSingle()
  if (claimedError) {
    console.error('[whatsapp/embedded-signup] Error checking waba_id ownership:', claimedError)
    return NextResponse.json({ error: t('whatsappConfig.validateFailed') }, { status: 500 })
  }
  if (claimed) {
    return NextResponse.json(
      { error: t('whatsappConfig.embeddedWabaElsewhere'), reason: 'waba_linked_elsewhere' },
      { status: 409 },
    )
  }
  return null
}

/**
 * POST /api/whatsapp/embedded-signup/complete
 *
 * Finishes Meta's Embedded Signup: code → WABA → phone number → save.
 *
 * First call `{ code, waba_id?, phone_number_id? }`: exchanges the
 * one-shot code, discovers the authorized WABA server-side (the body
 * ids are only hints), runs the locks, lists the WABA's numbers and
 * either saves or — when several numbers exist and no valid hint came —
 * answers `needs_phone_choice` and seals the token in a short-lived
 * httpOnly cookie (the code cannot be exchanged twice).
 *
 * Second call `{ phone_number_id }` (no code) with that cookie: re-runs
 * the locks with the session WABA, checks the chosen number is listed
 * under it, then saves.
 *
 * Meta failures answer `{ error, meta }` (same layer as the manual
 * form); flow failures answer `{ error, reason }`.
 */
export async function POST(request: NextRequest) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const appId = process.env.META_APP_ID?.trim()
    const appSecret = parseAppSecrets(process.env.META_APP_SECRET)[0]
    const platformVerifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim()
    if (!appId || !appSecret || !platformVerifyToken) {
      return NextResponse.json(
        { error: t('whatsappConfig.embeddedNotConfigured'), reason: 'not_configured' },
        { status: 503 },
      )
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null
    const code = asNonEmptyString(body?.code)
    const wabaHint = asNonEmptyString(body?.waba_id)
    const phoneHint = asNonEmptyString(body?.phone_number_id)

    let wabaId: string
    let accessToken: string
    let phoneNumberId: string

    if (code) {
      try {
        accessToken = await exchangeEmbeddedSignupCode({ appId, appSecret, code })
      } catch (err) {
        const r = metaFailureResult(err, 'exchange_code', {}, LOG_TAG)
        return NextResponse.json(r.body, { status: r.status })
      }

      let discovered: string[]
      try {
        discovered = await discoverWabaIds({ appId, appSecret, userToken: accessToken })
      } catch (err) {
        const r = metaFailureResult(err, 'discover_waba', {}, LOG_TAG)
        return NextResponse.json(r.body, { status: r.status })
      }

      const pickedWaba = pickWabaId(discovered, wabaHint)
      if (!pickedWaba.ok) return unprocessable(pickedWaba.reason)
      wabaId = pickedWaba.wabaId

      const locked = await checkWabaLocks(wabaId, accessToken, accountId)
      if (locked) return locked

      const listed = await listNumbersOrFail(wabaId, accessToken)
      if (!listed.ok) return listed.res
      const numbers = listed.numbers

      const pickedPhone = pickPhoneNumber(numbers, phoneHint)
      if (!pickedPhone.ok) {
        if (pickedPhone.reason === 'no_phone_number') return unprocessable('no_phone_number')
        const res = NextResponse.json({
          needs_phone_choice: true,
          phone_numbers: numbers.map((n) => ({
            id: n.id,
            display_phone_number: n.display_phone_number,
            verified_name: n.verified_name,
          })),
        })
        return setPendingCookie(
          res,
          sealPendingSession({ accountId, wabaId, accessToken }),
          PENDING_SESSION_MAX_AGE_S,
        )
      }
      phoneNumberId = pickedPhone.phoneNumberId
    } else {
      const sealed = request.cookies.get(PENDING_SESSION_COOKIE)?.value
      if (!sealed) {
        return NextResponse.json(
          { error: t('whatsappConfig.embeddedCodeRequired'), reason: 'code_required' },
          { status: 400 },
        )
      }
      const session = openPendingSession(sealed, accountId)
      if (!session) return unprocessable('session_expired')
      wabaId = session.wabaId
      accessToken = session.accessToken

      const locked = await checkWabaLocks(wabaId, accessToken, accountId)
      if (locked) return locked

      const listed = await listNumbersOrFail(wabaId, accessToken)
      if (!listed.ok) return listed.res
      const numbers = listed.numbers
      if (!phoneHint || !numbers.some((n) => n.id === phoneHint)) {
        return unprocessable('no_phone_number')
      }
      phoneNumberId = phoneHint
    }

    const r = await saveWhatsAppConnection({
      supabase,
      accountId,
      userId,
      phoneNumberId,
      wabaId,
      accessToken,
      verifyToken: generateVerifyToken(),
      pin: generateRegistrationPin(),
      source: 'embedded_signup',
      webhookOverride: {
        callbackUri: `${getBaseUrl(request)}/api/whatsapp/webhook`,
        verifyToken: platformVerifyToken,
      },
    })
    const res = NextResponse.json(r.body, { status: r.status })
    // Saved: the pending session has served its purpose. On a failed
    // save it is kept so the user can pick another number in time.
    if (r.status === 200 && request.cookies.has(PENDING_SESSION_COOKIE)) {
      setPendingCookie(res, '', 0)
    }
    return res
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    // Message only: never the error object, which could carry request
    // details. Meta helpers never put tokens or URLs in their messages.
    console.error(
      'Error in WhatsApp embedded-signup complete POST:',
      error instanceof Error ? error.message : 'unknown error',
    )
    return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
  }
}
