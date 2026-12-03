// Supabase Auth (GoTrue) always replies in English, regardless of
// NEXT_PUBLIC_APP_LOCALE -- its error messages never pass through our own
// i18n catalogue. The auth pages (login/signup/forgot-password/reset-password)
// showed error.message verbatim, so a Spanish/Portuguese/Korean install still
// saw "Invalid login credentials" in English (reported in production).
//
// Maps the handful of GoTrue error strings our own auth pages can trigger to a
// key under the LibErrors.supabaseAuth translation namespace. An unrecognized
// message returns null so the caller falls back to the raw text instead of
// hiding an unexpected error.
const KNOWN_SUPABASE_AUTH_ERRORS: Record<string, string> = {
  "invalid login credentials": "invalidCredentials",
  "email not confirmed": "emailNotConfirmed",
  "user already registered": "userAlreadyRegistered",
  "new password should be different from the old password": "samePassword",
};

export function supabaseAuthErrorKey(message: string): string | null {
  return KNOWN_SUPABASE_AUTH_ERRORS[message.trim().toLowerCase()] ?? null;
}
