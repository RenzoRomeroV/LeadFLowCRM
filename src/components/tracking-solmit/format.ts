/** Fixed categorical order: color follows the entity's slot, never its rank among survivors. */
export const CATEGORY_COLORS = [
  'var(--ts-cat-1)',
  'var(--ts-cat-2)',
  'var(--ts-cat-3)',
  'var(--ts-cat-4)',
  'var(--ts-cat-5)',
  'var(--ts-cat-6)',
] as const
export const OTHER_COLOR = 'var(--ts-cat-other)'

/** GA4 default channel groups in a fixed color order. */
export const CHANNEL_ORDER = [
  'Direct',
  'Organic Search',
  'Organic Social',
  'Referral',
  'Paid Search',
  'Email',
] as const

export const DEVICE_ORDER = ['desktop', 'mobile', 'tablet'] as const

export const LINK_TYPES = ['interno', 'subpagina', 'externo', 'whatsapp'] as const

export function colorForKey(key: string | null, order: readonly string[]): string {
  const i = key ? order.indexOf(key) : -1
  return i >= 0 && i < CATEGORY_COLORS.length ? CATEGORY_COLORS[i] : OTHER_COLOR
}

/**
 * Short label for where a clicked link leads. Same-page anchors keep their
 * "#section" (Solmit's menu is all anchors: dropping it showed every menu
 * item as "/"); hash-router routes ("#/Inicio") are not sections, so they go.
 */
export function linkDestination(url: string | null): { label: string; href: string | null } {
  if (!url) return { label: '—', href: null }
  try {
    const u = new URL(url)
    if (/(^|\.)wa\.me$|whatsapp\.com$/.test(u.hostname)) return { label: 'WhatsApp', href: url }
    const path = decodeURIComponent(u.pathname).replace(/\/$/, '') || '/'
    const anchor = u.hash && !u.hash.startsWith('#/') ? decodeURIComponent(u.hash) : ''
    const where = path === '/' && anchor ? `/${anchor}` : `${path}${anchor}`
    const solmit = /(^|\.)solmitsac\.net$/.test(u.hostname)
    return { label: solmit ? where : `${u.hostname}${where === '/' ? '' : where}`, href: url }
  } catch {
    return { label: url, href: null }
  }
}

/** Share of `part` in `whole` as 0..100, or null when the whole is 0 (never NaN). */
export function pct(part: number, whole: number): number | null {
  if (!whole || !Number.isFinite(part) || !Number.isFinite(whole)) return null
  return (part / whole) * 100
}

/** "1 min 05 s" / "42 s" / "1 h 02 min". */
export function formatSeconds(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

/**
 * Series keys (`YYYY-MM-DD` / `YYYY-MM-DDTHH`) are already wall-clock time in
 * the GA4 property zone (America/Lima). Anchoring them at UTC and formatting
 * with `timeZone: 'UTC'` shows the key's own hour whatever the viewer's zone.
 */
export function seriesKeyToUtcDate(key: string): Date {
  const [day, hour] = key.split('T')
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, hour ? Number(hour.slice(0, 2)) : 0))
}

export function seriesKeyLabel(
  key: string,
  granularity: 'day' | 'hour',
  locale: string,
  long = false,
): string {
  const date = seriesKeyToUtcDate(key)
  const opts: Intl.DateTimeFormatOptions =
    granularity === 'hour'
      ? long
        ? { weekday: 'short', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }
        : { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }
      : long
        ? { weekday: 'short', day: 'numeric', month: 'short' }
        : { day: 'numeric', month: 'short' }
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(date)
}
