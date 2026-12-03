// Facebook connect runs in a popup window instead of navigating the whole
// CRM away. The OAuth callback still lands on /settings?tab=social&...;
// when that page finds itself inside the popup it posts the result to the
// window that opened it and closes.

export const SOCIAL_POPUP_MESSAGE_TYPE = 'leadflow:social-connect'

export interface SocialConnectResult {
  connected: string | null
  error: string | null
}

export interface SocialPopupMessage extends SocialConnectResult {
  type: typeof SOCIAL_POPUP_MESSAGE_TYPE
}

/** The message to post to the opener, or null when there is no result to report. */
export function buildSocialPopupMessage(params: SocialConnectResult): SocialPopupMessage | null {
  if (params.connected === null && params.error === null) return null
  return { type: SOCIAL_POPUP_MESSAGE_TYPE, connected: params.connected, error: params.error }
}

const isStringOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string'

/** The result carried by a popup message, or null for anything else (other origin, other message). */
export function parseSocialPopupMessage(
  origin: string,
  expectedOrigin: string,
  data: unknown,
): SocialConnectResult | null {
  if (origin !== expectedOrigin) return null
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (d.type !== SOCIAL_POPUP_MESSAGE_TYPE) return null
  if (!isStringOrNull(d.connected) || !isStringOrNull(d.error)) return null
  return { connected: d.connected, error: d.error }
}

// facebook.com's Cross-Origin-Opener-Policy severs window.opener once the
// popup visits it, so the result travels on a same-origin BroadcastChannel.
export const SOCIAL_POPUP_CHANNEL = 'leadflow-social-connect'
export const SOCIAL_POPUP_NAME = 'leadflow-social-connect'
export const SOCIAL_POPUP_FEATURES = 'popup,width=640,height=760'
