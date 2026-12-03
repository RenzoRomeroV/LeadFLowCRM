/**
 * Resolve whatever spelling/alias the caller typed to the canonical
 * IANA zone name `Intl` itself would use — found in review: without
 * this, `america/lima` or a legacy alias like `US/Eastern` gets stored
 * verbatim, and Google Calendar's API (Fase B/D) may reject a
 * non-canonical spelling even though `Intl.DateTimeFormat` accepts it
 * fine for validation. Call only after `validateAvailability` has
 * already confirmed the input is a real timezone.
 */
export function normalizeTimezone(timezone: string): string {
  return new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone
}
