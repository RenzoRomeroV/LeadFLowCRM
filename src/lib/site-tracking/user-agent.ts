/**
 * A deliberately tiny User-Agent reader for the site-visit log: enough
 * to show "Celular · Chrome · Android" next to a visit, no dependency.
 * Order matters — every Chromium browser also says "Chrome", every
 * iPhone also says "like Mac OS X", Android also says "Linux".
 * Brave sends a plain Chrome UA on purpose, so it reads as Chrome.
 */

export type Device = 'mobile' | 'tablet' | 'desktop'
export type Browser = 'Chrome' | 'Edge' | 'Firefox' | 'Safari' | 'Opera' | 'Samsung' | 'other'
export type Os = 'Windows' | 'macOS' | 'Android' | 'iOS' | 'Linux' | 'other'

export interface ParsedUserAgent {
  device: Device
  browser: Browser
  os: Os
}

function detectOs(ua: string): Os {
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS'
  if (/Android/.test(ua)) return 'Android'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Macintosh|Mac OS X/.test(ua)) return 'macOS'
  if (/CrOS/.test(ua)) return 'other'
  if (/Linux|X11/.test(ua)) return 'Linux'
  return 'other'
}

function detectBrowser(ua: string): Browser {
  if (/SamsungBrowser\//.test(ua)) return 'Samsung'
  if (/Edg(?:e|A|iOS)?\//.test(ua)) return 'Edge'
  if (/OPR\/|Opera|OPiOS\//.test(ua)) return 'Opera'
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox'
  if (/Chrome\/|CriOS\/|Chromium\//.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari'
  return 'other'
}

function detectDevice(ua: string): Device {
  if (/iPad|Tablet|PlayBook|Silk\//.test(ua)) return 'tablet'
  if (/Android/.test(ua) && !/Mobile/.test(ua)) return 'tablet'
  if (/Mobi|iPhone|iPod|Windows Phone/.test(ua)) return 'mobile'
  return 'desktop'
}

export function parseUserAgent(ua: string | null | undefined): ParsedUserAgent {
  const s = (ua ?? '').slice(0, 512)
  return { device: detectDevice(s), browser: detectBrowser(s), os: detectOs(s) }
}

const BOT_UA = /bot\b|bot\/|crawl|spider|slurp|facebookexternalhit|embedly|lighthouse|pingdom|uptime/i

/** Search-engine / link-preview crawlers that run the page's JS. Their visits are not stored. */
export function isBotUserAgent(ua: string | null | undefined): boolean {
  return !!ua && BOT_UA.test(ua)
}
