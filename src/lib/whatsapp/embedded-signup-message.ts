/**
 * Parser for the `postMessage` events Meta's Embedded Signup popup sends
 * to the opener window (sessionInfoVersion 3). Pure, so the origin check
 * and the event mapping are unit-tested apart from the React component.
 *
 * What it carries is only a HINT: the server re-discovers the WABA and
 * the phone number from the exchanged token and accepts the hint only
 * when it matches.
 */

export type EmbeddedSignupEvent =
  | { kind: 'finish'; wabaId: string | null; phoneNumberId: string | null }
  | { kind: 'cancel'; step: string | null }
  | { kind: 'error'; message: string | null }

/** `https:` and a host that is `facebook.com` or a subdomain of it. */
function isFacebookOrigin(origin: string): boolean {
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  const host = url.hostname.toLowerCase()
  return host === 'facebook.com' || host.endsWith('.facebook.com')
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseEmbeddedSignupMessage(
  origin: string,
  data: unknown,
): EmbeddedSignupEvent | null {
  if (!isFacebookOrigin(origin)) return null

  let payload: unknown = data
  if (typeof data === 'string') {
    try {
      payload = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (!isRecord(payload) || payload.type !== 'WA_EMBEDDED_SIGNUP') return null

  const details = isRecord(payload.data) ? payload.data : {}

  switch (payload.event) {
    // FINISH: the user added a new number. FINISH_ONLY_WABA: the user
    // picked a WABA they already had, with no new number.
    case 'FINISH':
    case 'FINISH_ONLY_WABA':
      return {
        kind: 'finish',
        wabaId: stringOrNull(details.waba_id),
        phoneNumberId: stringOrNull(details.phone_number_id),
      }
    case 'CANCEL':
      return { kind: 'cancel', step: stringOrNull(details.current_step) }
    case 'ERROR':
      return { kind: 'error', message: stringOrNull(details.error_message) }
    default:
      return null
  }
}
