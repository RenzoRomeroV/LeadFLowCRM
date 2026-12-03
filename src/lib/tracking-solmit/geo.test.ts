import { describe, expect, it } from 'vitest'

import { COUNTRY_CENTROIDS, PERU_REGIONS, normalizePeruRegion, summarizeGeo } from './geo'

describe('normalizePeruRegion', () => {
  it.each([
    ['Arequipa', null, 'arequipa'],
    ['Cusco', null, 'cusco'],
    ['Cuzco', null, 'cusco'],
    ['Junín', null, 'junin'],
    ['Junin Region', null, 'junin'],
    ['Departamento de La Libertad', null, 'la-libertad'],
    ['San Martín', null, 'san-martin'],
    ['Madre de Dios Region', null, 'madre-de-dios'],
    ['Áncash', null, 'ancash'],
    ['Apurimac', null, 'apurimac'],
    ['Huánuco', null, 'huanuco'],
    ['Callao', null, 'callao'],
    ['Callao Region', 'Callao', 'callao'],
    ['Constitutional Province of Callao', null, 'callao'],
    // Lima: the metro area vs the rest of the department
    ['Lima', 'Lima', 'lima-metropolitana'],
    ['Lima Province', null, 'lima-metropolitana'],
    ['Metropolitan Municipality of Lima', null, 'lima-metropolitana'],
    ['Lima Region', 'Lima', 'lima-metropolitana'],
    ['Lima Region', 'Miraflores', 'lima-metropolitana'],
    ['Lima Region', 'Huacho', 'lima'],
    ['Lima Region', null, 'lima'],
    ['Departamento de Lima', 'Cañete', 'lima'],
  ])('%s (city %s) → %s', (region, city, key) => {
    expect(normalizePeruRegion(region, city)).toBe(key)
  })

  it('returns null for unknown or unset regions', () => {
    expect(normalizePeruRegion(null, null)).toBeNull()
    expect(normalizePeruRegion('(not set)', null)).toBeNull()
    expect(normalizePeruRegion('Atlantis', null)).toBeNull()
  })

  it('knows all 24 departments + Callao + Lima Metropolitana', () => {
    expect(Object.keys(PERU_REGIONS)).toHaveLength(26)
    for (const r of Object.values(PERU_REGIONS)) {
      expect(r.lat).toBeGreaterThan(-19)
      expect(r.lat).toBeLessThan(0)
      expect(r.lng).toBeGreaterThan(-82)
      expect(r.lng).toBeLessThan(-68)
    }
  })
})

describe('COUNTRY_CENTROIDS', () => {
  it('covers the Americas, Spain and the US', () => {
    for (const id of ['PE', 'US', 'MX', 'CO', 'CL', 'AR', 'BR', 'EC', 'BO', 'VE', 'ES', 'CA', 'PA', 'UY', 'PY']) {
      expect(COUNTRY_CENTROIDS[id], id).toBeDefined()
    }
  })
})

describe('summarizeGeo', () => {
  it('puts Peru departments and other countries on the map; unknowns only in the tables', () => {
    const s = summarizeGeo([
      { countryId: 'PE', country: 'Peru', region: 'Lima Region', city: 'Lima', users: 5 },
      { countryId: 'PE', country: 'Peru', region: 'Lima', city: 'San Isidro', users: 2 },
      { countryId: 'PE', country: 'Peru', region: 'Arequipa', city: 'Arequipa', users: 1 },
      { countryId: 'PE', country: 'Peru', region: null, city: null, users: 1 },
      { countryId: 'US', country: 'United States', region: 'Virginia', city: 'Ashburn', users: 3 },
      { countryId: 'XK', country: 'Kosovo', region: null, city: null, users: 1 },
      { countryId: null, country: null, region: null, city: null, users: 2 },
    ])
    expect(s.points).toEqual([
      expect.objectContaining({ id: 'pe-lima-metropolitana', kind: 'region', users: 7 }),
      expect.objectContaining({ id: 'country-US', kind: 'country', users: 3 }),
      expect.objectContaining({ id: 'pe-arequipa', kind: 'region', users: 1 }),
    ])
    expect(s.countries).toEqual([
      { countryId: 'PE', country: 'Peru', users: 9 },
      { countryId: 'US', country: 'United States', users: 3 },
      { countryId: null, country: null, users: 2 },
      { countryId: 'XK', country: 'Kosovo', users: 1 },
    ])
    expect(s.unmappedUsers).toBe(4)
    expect(s.cities[0]).toEqual({ countryId: 'PE', country: 'Peru', region: 'Lima Region', city: 'Lima', users: 5 })
  })

  it('is empty for no data', () => {
    expect(summarizeGeo([])).toEqual({ points: [], countries: [], cities: [], unmappedUsers: 0 })
  })
})
