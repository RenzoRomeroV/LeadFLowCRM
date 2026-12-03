import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import {
  listWabaPhoneNumbers,
  registerPhoneNumber,
  subscribeWabaToApp,
  verifyPhoneNumber,
} from '@/lib/whatsapp/meta-api'
import {
  explainMetaError,
  metaErrorPayload,
  type MetaConnectStep,
  type MetaErrorContext,
} from '@/lib/whatsapp/meta-error-explain'
import {
  describeWabaPhoneMismatch,
  phoneNumberBelongsToWaba,
} from '@/lib/whatsapp/waba-pairing'
import { encrypt } from '@/lib/whatsapp/encryption'
import { resolveVerifyTokenForSave } from '@/lib/whatsapp/verify-token'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export interface SaveConnectionInput {
  /** Session-scoped client (RLS) — the one `requireRole` returns. */
  supabase: SupabaseClient
  accountId: string
  userId: string
  /** Already validated as a numeric Meta id by the caller. */
  phoneNumberId: string
  wabaId: string | null
  accessToken: string
  /** Passed as-is to `resolveVerifyTokenForSave`; raw body values may be null or ''. */
  verifyToken: string | null | undefined
  /** Already validated as /^\d{6}$/ by the caller (or null / empty / absent). */
  pin: string | null | undefined
  source: 'manual' | 'embedded_signup'
  /**
   * Embedded Signup only: subscribe the WABA with a per-WABA webhook
   * override (instead of the plain subscribe) so Meta routes its
   * messages here.
   */
  webhookOverride?: { callbackUri: string; verifyToken: string }
}

export interface SaveConnectionResult {
  status: number
  body: Record<string, unknown>
}

// Lazy-initialised service-role client. We need it to detect a
// phone_number_id already claimed by a *different* user — under RLS,
// the user's own session can't see other users' rows, so the conflict
// would be invisible without the service role.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null
export function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
  }
  return _adminClient
}

/**
 * Shape every failed Meta call into `{ error, meta }` — the actionable
 * text plus the code / subcode / fbtrace_id / step a user can quote to
 * Meta support. Status is 400 when the fix is on the user's side (token,
 * ids, PIN) and 502 when Meta has to change something (issue #505).
 *
 * `logTag` only prefixes the server log line; it defaults to the manual
 * form's tag so `/api/whatsapp/config` logs stay as they were.
 */
export function metaFailureResult(
  err: unknown,
  step: MetaConnectStep,
  ctx: MetaErrorContext,
  logTag: string = 'whatsapp/config',
): SaveConnectionResult {
  const explained = explainMetaError(err, step, ctx)
  console.error(`[${logTag}] Meta ${step} failed:`, explained.metaMessage, {
    code: explained.code,
    subcode: explained.subcode,
    fbtrace_id: explained.fbtraceId,
  })
  return {
    status: explained.httpStatus,
    body: { error: explained.summary, meta: metaErrorPayload(explained) },
  }
}

/**
 * Verify → register → subscribe → persist a WhatsApp connection for an
 * account. Extracted from `POST /api/whatsapp/config` so other entry
 * points (Embedded Signup) share the exact same pipeline.
 *
 * Every Meta failure answers `{ error, meta: { code, subcode,
 * fbtrace_id, step, field, message } }` — `error` is the actionable
 * text, `meta` is what to quote to Meta support. 400 = fix it on the
 * form (token / ids / PIN), 502 = Meta has to change something.
 *
 * Unexpected exceptions are NOT caught here: they propagate to the
 * caller, whose own try/catch maps them to its 500.
 */
export async function saveWhatsAppConnection(
  input: SaveConnectionInput,
): Promise<SaveConnectionResult> {
  const {
    supabase,
    accountId,
    userId,
    phoneNumberId: phone_number_id,
    wabaId: waba_id,
    accessToken: access_token,
    verifyToken: verify_token,
    pin,
    source,
    webhookOverride,
  } = input

  const metaCtx: MetaErrorContext = { phoneNumberId: phone_number_id, wabaId: waba_id || null }
  const logTag = source === 'embedded_signup' ? 'whatsapp/embedded-signup' : 'whatsapp/config'

  // Reject if another account has already claimed this phone_number_id.
  // wacrm is single-tenant-per-WhatsApp-number — letting two accounts
  // bind the same number causes the webhook's `.single()` lookup to
  // throw PGRST116 ("multiple rows"), silently dropping every
  // inbound message. See issue #136. Post-multi-user we key on
  // account_id (not user_id) since teammates inside the same account
  // all share one config; the conflict is between accounts.
  const { data: claimed, error: claimedError } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('account_id')
    .eq('phone_number_id', phone_number_id)
    .neq('account_id', accountId)
    .maybeSingle()

  if (claimedError) {
    console.error('Error checking phone_number_id ownership:', claimedError)
    return {
      status: 500,
      body: { error: t('whatsappConfig.validateFailed') },
    }
  }

  if (claimed) {
    return {
      status: 409,
      body: {
        error:
          t('whatsappConfig.numberLinkedElsewhere'),
      },
    }
  }

  // Verify credentials with Meta BEFORE saving
  let phoneInfo
  try {
    phoneInfo = await verifyPhoneNumber({
      phoneNumberId: phone_number_id,
      accessToken: access_token,
    })
  } catch (err) {
    return metaFailureResult(err, 'verify_number', metaCtx, logTag)
  }

  // The number resolves — now make sure it lives under the WABA the
  // user typed. A foreign-but-valid WABA ID used to save fine and
  // subscribe the *wrong* account, surfacing days later as a webhook
  // that never fires. Failing here names the mismatch instead.
  if (waba_id) {
    let wabaNumbers
    try {
      wabaNumbers = await listWabaPhoneNumbers({
        wabaId: waba_id,
        accessToken: access_token,
      })
    } catch (err) {
      return metaFailureResult(err, 'waba_phone_numbers', metaCtx, logTag)
    }
    if (!phoneNumberBelongsToWaba(wabaNumbers, phone_number_id)) {
      return {
        status: 400,
        body: {
          error: describeWabaPhoneMismatch(wabaNumbers, phone_number_id, waba_id),
          field: 'waba_id',
          meta: {
            code: null,
            subcode: null,
            fbtrace_id: null,
            step: 'waba_phone_numbers',
            field: 'waba_id',
            message: 'phone_number_id is not listed under waba_id',
          },
        },
      }
    }
  }

  // Look up any pre-existing row for this account. Two reasons: we need
  // to know whether this number is already registered with Meta (so we
  // can skip /register when the user didn't provide a PIN this time
  // around), and we need the stored verify_token — the settings form
  // never shows it, so a save that leaves the field blank must keep it
  // rather than null it out.
  const { data: existing } = await supabase
    .from('whatsapp_config')
    .select('id, registered_at, phone_number_id, verify_token')
    .eq('account_id', accountId)
    .maybeSingle()

  // Encrypt sensitive tokens before storing
  let encryptedAccessToken: string
  let encryptedVerifyToken: string | null
  try {
    encryptedAccessToken = encrypt(access_token)
    encryptedVerifyToken = resolveVerifyTokenForSave(
      verify_token,
      existing?.verify_token ?? null
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown encryption error'
    console.error('Encryption failed:', message)
    return {
      status: 500,
      body: {
        error:
          t('whatsappConfig.encryptFailed'),
      },
    }
  }

  const sameNumber =
    existing?.phone_number_id === phone_number_id &&
    existing?.registered_at != null

  // Step 1: register the phone number for inbound webhooks.
  //
  // Attempted on first save AND whenever the user supplies a fresh
  // PIN (e.g. they rotated the 2FA PIN in Meta Manager). Skipped
  // when the same number is already registered and no PIN was
  // supplied — re-registering an already-active number with a
  // stale PIN would actually fail and undo the active subscription.
  let registeredAt: string | null = sameNumber ? existing.registered_at : null
  let registrationError: string | null = null
  let registrationMeta: ReturnType<typeof metaErrorPayload> | null = null
  // 133005 / 136025: the number already has a two-step PIN we don't know.
  let pinRequired = false
  // True when registration was deliberately skipped because no PIN
  // was supplied (see below). Distinct from registrationError — this
  // is not a failure, just an incomplete-but-valid save.
  let registrationSkipped = false

  // Embedded Signup always sends a fresh random PIN, so "a PIN was
  // supplied" means nothing there: re-running Quick connect on the
  // same, already-registered number would re-register with a PIN that
  // doesn't match the one set the first time (133005) and knock the
  // number offline. For that source only a new / unregistered number
  // triggers /register. The manual rule is unchanged.
  const pinSupplied = typeof pin === 'string' && pin.length > 0
  const needsRegistration =
    !sameNumber || (source === 'manual' && pinSupplied)
  if (needsRegistration) {
    if (!pin) {
      // No PIN provided. Meta TEST numbers (Developer Console) are
      // pre-registered by Meta and expose no two-step verification
      // PIN to set, so requiring one made them impossible to connect
      // (issue #242). The /register + PIN step only matters for
      // production numbers under a shared WABA (issue #136), so treat
      // it as best-effort: skip it, save the (already Meta-verified)
      // credentials as connected, and leave registered_at null. The
      // UI surfaces a separate "Not registered" banner with a path to
      // add a PIN later for users who do need inbound webhook routing.
      registrationSkipped = true
    } else {
      try {
        await registerPhoneNumber({
          phoneNumberId: phone_number_id,
          accessToken: access_token,
          pin,
        })
        registeredAt = new Date().toISOString()
      } catch (err) {
        const explained = explainMetaError(err, 'register', metaCtx)
        registrationError = explained.summary
        registrationMeta = metaErrorPayload(explained)
        pinRequired =
          source === 'embedded_signup' &&
          (explained.code === 133005 || explained.code === 136025)
        console.error('Phone number /register failed:', explained.metaMessage, registrationMeta)
        // We deliberately fall through and still save the row so the
        // user can retry without re-entering everything. The UI
        // surfaces `last_registration_error` so they see WHY it's
        // not actually live yet.
      }
    }
  }

  // Step 2: subscribe the WABA to this app. Idempotent on Meta's
  // side, so we call on every save and persist the timestamp.
  // Skipped only when there's no waba_id (legacy rows from before
  // we required it).
  //
  // With a webhook override (Embedded Signup) we make ONLY the
  // override call: it subscribes the WABA and sets the override in
  // one go, whereas a plain POST (no body) REMOVES an existing
  // override — doing plain-then-override would leave a reconnecting
  // WABA routed to the App's default callback if the second call
  // failed.
  //
  // A failure here used to be swallowed with a console.warn, which
  // left the user with a green "connected" banner and a webhook that
  // never fired. Without this subscription Meta delivers nothing, so
  // treat it as a failed connect and say why (issue #505). Nothing
  // has been written yet, so the user just fixes the cause and saves
  // again.
  let subscribedAppsAt: string | null = null
  if (waba_id) {
    try {
      if (webhookOverride) {
        await subscribeWabaToApp({
          wabaId: waba_id,
          accessToken: access_token,
          overrideCallbackUri: webhookOverride.callbackUri,
          verifyToken: webhookOverride.verifyToken,
        })
      } else {
        await subscribeWabaToApp({
          wabaId: waba_id,
          accessToken: access_token,
        })
      }
      subscribedAppsAt = new Date().toISOString()
    } catch (err) {
      return metaFailureResult(err, 'subscribe_waba', metaCtx, logTag)
    }
  }

  // Persist everything in one shot. If /register failed we still
  // store the credentials and the error so the UI can guide the
  // user through a retry.
  const baseRow = {
    phone_number_id,
    waba_id: waba_id || null,
    // Cached so the public Leads Web whatsapp-number endpoint
    // (RQ2026-1004) never needs a live Meta call on an anonymous,
    // unauthenticated path.
    display_phone_number: phoneInfo.display_phone_number ?? null,
    access_token: encryptedAccessToken,
    verify_token: encryptedVerifyToken,
    status: registrationError ? 'disconnected' : 'connected',
    connected_at: registrationError ? null : new Date().toISOString(),
    registered_at: registrationError ? null : registeredAt,
    subscribed_apps_at: subscribedAppsAt ?? null,
    last_registration_error: registrationError,
    updated_at: new Date().toISOString(),
  }

  if (existing) {
    const { error: updateError } = await supabase
      .from('whatsapp_config')
      .update(baseRow)
      .eq('account_id', accountId)

    if (updateError) {
      console.error('Error updating whatsapp_config:', updateError)
      return {
        status: 500,
        body: { error: t('whatsappConfig.updateFailed') },
      }
    }
  } else {
    // Insert with both columns: `account_id` is the tenancy key
    // (NOT NULL post-017, UNIQUE so duplicates trip the constraint
    // up-front), `user_id` is the audit column identifying which
    // member of the account saved the config.
    const { error: insertError } = await supabase
      .from('whatsapp_config')
      .insert({
        account_id: accountId,
        user_id: userId,
        ...baseRow,
      })

    if (insertError) {
      console.error('Error inserting whatsapp_config:', insertError)
      return {
        status: 500,
        body: { error: t('whatsappConfig.saveFailed') },
      }
    }
  }

  if (registrationError) {
    // Save succeeded but the number isn't actually live. Return
    // 200 with a structured error so the UI can show the specific
    // remediation step instead of a generic toast.
    return {
      status: 200,
      body: {
        success: false,
        saved: true,
        registered: false,
        registration_error: registrationError,
        error: registrationError,
        meta: registrationMeta,
        phone_info: phoneInfo,
        ...(pinRequired ? { pin_required: true } : {}),
      },
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      saved: true,
      registered: registeredAt != null,
      // Credentials are valid and saved, but inbound webhook
      // registration was skipped because no PIN was supplied (e.g. a
      // Meta test number). The UI shows the "Not registered" banner
      // rather than claiming the number is fully live.
      registration_skipped: registrationSkipped,
      phone_info: phoneInfo,
    },
  }
}
