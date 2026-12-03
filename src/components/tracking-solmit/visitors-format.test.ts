import { describe, expect, it } from 'vitest'

import { countryName, limaDayKey, limaShortDate, limaTime, pageLabel, returnsCount, urlLabel } from './visitors-format'

describe('limaTime', () => {
  it('formats HH:MM:SS in America/Lima whatever the viewer zone', () => {
    expect(limaTime('2026-11-30T19:05:09Z', 'es')).toBe('14:05:09')
    expect(limaTime('2026-12-01T04:59:59Z', 'en')).toBe('23:59:59')
    expect(limaTime('2026-12-01T05:00:00Z', 'es')).toBe('00:00:00')
  })
})

describe('limaDayKey / limaShortDate', () => {
  it('uses the Lima calendar day', () => {
    expect(limaDayKey('2026-12-01T04:59:59Z')).toBe('2026-11-30')
    expect(limaDayKey('2026-12-01T05:00:00Z')).toBe('2026-12-01')
    expect(limaShortDate('2026-12-01T04:59:59Z', 'es')).toMatch(/30/)
  })
})

describe('countryName', () => {
  it('names an ISO country code in the UI language', () => {
    expect(countryName('PE', 'es')).toBe('Perú')
    expect(countryName('PE', 'en')).toBe('Peru')
  })

  it('passes through anything that is not a code', () => {
    expect(countryName('Peru', 'es')).toBe('Peru')
    expect(countryName(null, 'es')).toBeNull()
  })
})

describe('pageLabel', () => {
  it('prefers the path, naming the home page', () => {
    expect(pageLabel('/', 'Inicio')).toBe('Inicio')
    expect(pageLabel('/index.html', 'Inicio')).toBe('Inicio')
    expect(pageLabel('/nosotros.html', 'Inicio')).toBe('/nosotros.html')
    expect(pageLabel(null, 'Inicio')).toBe('Inicio')
  })
})

describe('urlLabel', () => {
  it('shortens a destination URL to host + path', () => {
    expect(urlLabel('https://ainative.solmitsac.net/servicios?x=1')).toBe('ainative.solmitsac.net/servicios')
    expect(urlLabel('https://www.solmitsac.net/')).toBe('solmitsac.net')
    expect(urlLabel('https://wa.me/51914547046')).toBe('wa.me/51914547046')
    expect(urlLabel('#contacto')).toBe('#contacto')
    expect(urlLabel('mailto:info@solmit.net')).toBe('mailto:info@solmit.net')
    expect(urlLabel(null)).toBeNull()
  })
})

describe('returnsCount', () => {
  it('counts the returns after the first visit', () => {
    expect(returnsCount(1)).toBe(0)
    expect(returnsCount(2)).toBe(1)
    expect(returnsCount(5)).toBe(4)
  })
})
