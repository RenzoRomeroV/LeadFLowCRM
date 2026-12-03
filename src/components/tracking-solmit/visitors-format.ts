import { TRACKING_TZ } from '@/lib/tracking-solmit/range'

/** HH:MM:SS in America/Lima (explicit zone — the viewer's own zone never matters). */
export function limaTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TRACKING_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso))
}

/** `YYYY-MM-DD` of the Lima calendar day. */
export function limaDayKey(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TRACKING_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso))
}

/** "lun 30 nov" in Lima. */
export function limaShortDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TRACKING_TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso))
}

/** "PE" → "Perú" / "Peru"; anything else as-is. */
export function countryName(code: string | null, locale: string): string | null {
  if (!code) return null
  if (!/^[A-Z]{2}$/.test(code)) return code
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

export function pageLabel(path: string | null, home: string): string {
  if (!path || path === '/' || path === '/index.html') return home
  return path
}

/** Destination of a click, short: host (without www) + path, no query. */
export function urlLabel(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return url
    const path = u.pathname === '/' ? '' : u.pathname
    return `${u.hostname.replace(/^www\./, '')}${path}`
  } catch {
    return url
  }
}

/** "Volvió N veces": visits after the first one. */
export function returnsCount(sessions: number): number {
  return Math.max(0, sessions - 1)
}
