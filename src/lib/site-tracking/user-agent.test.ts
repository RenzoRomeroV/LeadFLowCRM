import { describe, expect, it } from 'vitest'

import { isBotUserAgent, parseUserAgent } from './user-agent'

const UA = {
  chromeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  safariIpad:
    'Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  samsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  opera:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
  firefoxIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  googlebot:
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
}

describe('parseUserAgent', () => {
  it.each([
    [UA.chromeWin, { device: 'desktop', browser: 'Chrome', os: 'Windows' }],
    [UA.edgeWin, { device: 'desktop', browser: 'Edge', os: 'Windows' }],
    [UA.firefoxLinux, { device: 'desktop', browser: 'Firefox', os: 'Linux' }],
    [UA.safariMac, { device: 'desktop', browser: 'Safari', os: 'macOS' }],
    [UA.safariIphone, { device: 'mobile', browser: 'Safari', os: 'iOS' }],
    [UA.chromeIphone, { device: 'mobile', browser: 'Chrome', os: 'iOS' }],
    [UA.safariIpad, { device: 'tablet', browser: 'Safari', os: 'iOS' }],
    [UA.chromeAndroid, { device: 'mobile', browser: 'Chrome', os: 'Android' }],
    [UA.androidTablet, { device: 'tablet', browser: 'Chrome', os: 'Android' }],
    [UA.samsung, { device: 'mobile', browser: 'Samsung', os: 'Android' }],
    [UA.opera, { device: 'desktop', browser: 'Opera', os: 'Windows' }],
    [UA.firefoxIos, { device: 'mobile', browser: 'Firefox', os: 'iOS' }],
  ])('%s', (ua, expected) => {
    expect(parseUserAgent(ua)).toEqual(expected)
  })

  it('reports Brave as Chrome (Brave sends a plain Chrome UA)', () => {
    expect(parseUserAgent(UA.chromeWin).browser).toBe('Chrome')
  })

  it('falls back to other/desktop for empty or unknown UAs', () => {
    expect(parseUserAgent(null)).toEqual({ device: 'desktop', browser: 'other', os: 'other' })
    expect(parseUserAgent('curl/8.0')).toEqual({ device: 'desktop', browser: 'other', os: 'other' })
  })
})

describe('isBotUserAgent', () => {
  it('flags crawlers but not real browsers', () => {
    expect(isBotUserAgent(UA.googlebot)).toBe(true)
    expect(isBotUserAgent('facebookexternalhit/1.1')).toBe(true)
    expect(isBotUserAgent('Mozilla/5.0 (compatible; bingbot/2.0)')).toBe(true)
    expect(isBotUserAgent(UA.chromeWin)).toBe(false)
    expect(isBotUserAgent(UA.safariIphone)).toBe(false)
    expect(isBotUserAgent(null)).toBe(false)
  })
})
