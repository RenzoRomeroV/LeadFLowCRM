import crypto from 'crypto'

export const STATE_COOKIE_NAME = 'social_oauth_state'
// Set when the Facebook connect runs in a popup window, so the callback can
// tell the settings page to report back to the CRM window and close.
export const POPUP_COOKIE_NAME = 'social_oauth_popup'
// A distinct cookie name so the Google Calendar OAuth flow
// (src/app/api/google-calendar/*) never collides with this Facebook/
// Instagram one if an admin somehow starts both in the same browser.
export const GOOGLE_STATE_COOKIE_NAME = 'google_oauth_state'

export function generateState(): string {
  return crypto.randomBytes(24).toString('hex')
}

export function stateCookieOptions() {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'lax' as const,
    maxAge: 600,
    path: '/',
  }
}
