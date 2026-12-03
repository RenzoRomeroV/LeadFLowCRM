import type { GeoRow, GeoSummary, MapPoint } from './types'

/**
 * Approximate centroids (lat, lng) by ISO 3166-1 alpha-2 — good enough to
 * place a bubble. Covers the Americas, Spain/Europe and the countries that
 * usually show up in a Peruvian B2B site's traffic. Anything else goes to
 * the side table only.
 */
export const COUNTRY_CENTROIDS: Record<string, [number, number]> = {
  // South America
  PE: [-9.19, -75.02],
  AR: [-38.42, -63.62],
  BO: [-16.29, -63.59],
  BR: [-14.24, -51.93],
  CL: [-35.68, -71.54],
  CO: [4.57, -74.3],
  EC: [-1.83, -78.18],
  GY: [4.86, -58.93],
  PY: [-23.44, -58.44],
  SR: [3.92, -56.03],
  UY: [-32.52, -55.77],
  VE: [6.42, -66.59],
  // Central America & Caribbean
  BZ: [17.19, -88.5],
  CR: [9.75, -83.75],
  CU: [21.52, -77.78],
  DO: [18.74, -70.16],
  GT: [15.78, -90.23],
  HN: [15.2, -86.24],
  HT: [18.97, -72.29],
  JM: [18.11, -77.3],
  NI: [12.87, -85.21],
  PA: [8.54, -80.78],
  PR: [18.22, -66.59],
  SV: [13.79, -88.9],
  TT: [10.69, -61.22],
  // North America
  CA: [56.13, -106.35],
  MX: [23.63, -102.55],
  US: [39.83, -98.58],
  // Europe
  ES: [40.46, -3.75],
  PT: [39.4, -8.22],
  FR: [46.23, 2.21],
  DE: [51.17, 10.45],
  IT: [41.87, 12.57],
  GB: [55.38, -3.44],
  IE: [53.41, -8.24],
  NL: [52.13, 5.29],
  BE: [50.5, 4.47],
  CH: [46.82, 8.23],
  AT: [47.52, 14.55],
  SE: [60.13, 18.64],
  NO: [60.47, 8.47],
  DK: [56.26, 9.5],
  FI: [61.92, 25.75],
  PL: [51.92, 19.15],
  RO: [45.94, 24.97],
  BG: [42.73, 25.49],
  CZ: [49.82, 15.47],
  GR: [39.07, 21.82],
  HU: [47.16, 19.5],
  UA: [48.38, 31.17],
  RU: [61.52, 105.32],
  TR: [38.96, 35.24],
  // Asia / Middle East
  CN: [35.86, 104.2],
  HK: [22.32, 114.17],
  IN: [20.59, 78.96],
  JP: [36.2, 138.25],
  KR: [35.91, 127.77],
  SG: [1.35, 103.82],
  PH: [12.88, 121.77],
  ID: [-0.79, 113.92],
  VN: [14.06, 108.28],
  TH: [15.87, 100.99],
  MY: [4.21, 101.98],
  PK: [30.38, 69.35],
  BD: [23.68, 90.36],
  IL: [31.05, 34.85],
  AE: [23.42, 53.85],
  SA: [23.89, 45.08],
  // Africa / Oceania
  ZA: [-30.56, 22.94],
  NG: [9.08, 8.68],
  EG: [26.82, 30.8],
  MA: [31.79, -7.09],
  KE: [-0.02, 37.91],
  AU: [-25.27, 133.78],
  NZ: [-40.9, 174.89],
}

/** Peru's 24 departments + Callao + Lima Metropolitana (approximate centroids). */
export const PERU_REGIONS: Record<string, { name: string; lat: number; lng: number }> = {
  amazonas: { name: 'Amazonas', lat: -5.2, lng: -78.1 },
  ancash: { name: 'Áncash', lat: -9.4, lng: -77.6 },
  apurimac: { name: 'Apurímac', lat: -14.0, lng: -73.0 },
  arequipa: { name: 'Arequipa', lat: -15.9, lng: -72.4 },
  ayacucho: { name: 'Ayacucho', lat: -13.9, lng: -74.0 },
  cajamarca: { name: 'Cajamarca', lat: -6.3, lng: -78.7 },
  callao: { name: 'Callao', lat: -12.05, lng: -77.13 },
  cusco: { name: 'Cusco', lat: -13.2, lng: -72.0 },
  huancavelica: { name: 'Huancavelica', lat: -12.9, lng: -75.0 },
  huanuco: { name: 'Huánuco', lat: -9.4, lng: -76.0 },
  ica: { name: 'Ica', lat: -14.3, lng: -75.6 },
  junin: { name: 'Junín', lat: -11.5, lng: -74.9 },
  'la-libertad': { name: 'La Libertad', lat: -8.0, lng: -78.4 },
  lambayeque: { name: 'Lambayeque', lat: -6.4, lng: -79.8 },
  lima: { name: 'Lima (región)', lat: -11.6, lng: -76.7 },
  'lima-metropolitana': { name: 'Lima Metropolitana', lat: -12.05, lng: -77.03 },
  loreto: { name: 'Loreto', lat: -4.3, lng: -75.0 },
  'madre-de-dios': { name: 'Madre de Dios', lat: -11.8, lng: -70.8 },
  moquegua: { name: 'Moquegua', lat: -16.8, lng: -70.9 },
  pasco: { name: 'Pasco', lat: -10.4, lng: -75.5 },
  piura: { name: 'Piura', lat: -5.2, lng: -80.3 },
  puno: { name: 'Puno', lat: -14.9, lng: -70.0 },
  'san-martin': { name: 'San Martín', lat: -7.2, lng: -76.7 },
  tacna: { name: 'Tacna', lat: -17.6, lng: -70.3 },
  tumbes: { name: 'Tumbes', lat: -3.8, lng: -80.5 },
  ucayali: { name: 'Ucayali', lat: -9.6, lng: -73.8 },
}

/** Districts of Lima Metropolitana — GA often reports them under "Lima Region". */
const LIMA_METRO_CITIES = new Set(
  [
    'lima', 'ancon', 'ate', 'ate vitarte', 'barranco', 'brena', 'carabayllo', 'chaclacayo', 'chorrillos',
    'cieneguilla', 'comas', 'el agustino', 'independencia', 'jesus maria', 'la molina', 'la victoria',
    'lince', 'los olivos', 'lurigancho', 'lurin', 'magdalena del mar', 'miraflores', 'pachacamac',
    'pucusana', 'pueblo libre', 'puente piedra', 'punta hermosa', 'punta negra', 'rimac',
    'san bartolo', 'san borja', 'san isidro', 'san juan de lurigancho', 'san juan de miraflores',
    'san luis', 'san martin de porres', 'san miguel', 'santa anita', 'santa maria del mar',
    'santa rosa', 'santiago de surco', 'surco', 'surquillo', 'villa el salvador',
    'villa maria del triunfo', 'chosica',
  ],
)

function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const NOT_SET = new Set(['', '(not set)', 'not set'])

const ALIASES: Record<string, string> = {
  cuzco: 'cusco',
  'el callao': 'callao',
  'lima metropolitana': 'lima-metropolitana',
  'metropolitan lima': 'lima-metropolitana',
}

/**
 * Maps a GA4 `region` (English or Spanish, with/without accents, "X Region",
 * "Departamento de X", …) to a `PERU_REGIONS` key. Lima is split: the metro
 * area (by qualifier or by district name in `city`) vs the rest of the
 * department. Returns null when it can't be placed.
 */
export function normalizePeruRegion(region: string | null, city: string | null): string | null {
  if (!region) return null
  const folded = fold(region)
  if (NOT_SET.has(folded)) return null

  const metroQualifier = /\b(province|provincia|metropolitan|metropolitana)\b/.test(folded)
  const regionQualifier = /\b(region|department|departamento)\b/.test(folded)

  const stripped = folded
    .replace(/\b(constitutional province of|provincia constitucional del?|metropolitan municipality of|municipalidad metropolitana de)\b/g, '')
    .replace(/\b(departamento de|department of|region de|region of|gobierno regional de|provincia de|province of)\b/g, '')
    .replace(/\b(region|department|departamento|province|provincia)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (ALIASES[stripped]) return ALIASES[stripped]

  if (stripped === 'lima') {
    if (metroQualifier && !regionQualifier) return 'lima-metropolitana'
    const foldedCity = city ? fold(city) : ''
    if (foldedCity && !NOT_SET.has(foldedCity)) {
      return LIMA_METRO_CITIES.has(foldedCity) ? 'lima-metropolitana' : 'lima'
    }
    return regionQualifier ? 'lima' : 'lima-metropolitana'
  }

  const key = stripped.replace(/ /g, '-')
  return key in PERU_REGIONS ? key : null
}

const byUsersDesc = <T extends { users: number }>(a: T, b: T) => b.users - a.users

export function summarizeGeo(rows: GeoRow[]): GeoSummary {
  const points = new Map<string, MapPoint>()
  const countries = new Map<string, { countryId: string | null; country: string | null; users: number }>()
  let unmappedUsers = 0

  for (const row of rows) {
    const countryKey = row.countryId ?? row.country ?? '(not set)'
    const c = countries.get(countryKey) ?? { countryId: row.countryId, country: row.country, users: 0 }
    c.users += row.users
    countries.set(countryKey, c)

    if (row.countryId === 'PE') {
      const key = normalizePeruRegion(row.region, row.city)
      if (!key) {
        unmappedUsers += row.users
        continue
      }
      const id = `pe-${key}`
      const r = PERU_REGIONS[key]
      const p = points.get(id) ?? { id, kind: 'region' as const, code: key, label: r.name, lat: r.lat, lng: r.lng, users: 0 }
      p.users += row.users
      points.set(id, p)
      continue
    }

    const centroid = row.countryId ? COUNTRY_CENTROIDS[row.countryId] : undefined
    if (!row.countryId || !centroid) {
      unmappedUsers += row.users
      continue
    }
    const id = `country-${row.countryId}`
    const p = points.get(id) ?? {
      id,
      kind: 'country' as const,
      code: row.countryId,
      label: row.country ?? row.countryId,
      lat: centroid[0],
      lng: centroid[1],
      users: 0,
    }
    p.users += row.users
    points.set(id, p)
  }

  return {
    points: [...points.values()].filter((p) => p.users > 0).sort(byUsersDesc),
    countries: [...countries.values()].sort(byUsersDesc),
    cities: [...rows].sort(byUsersDesc).slice(0, 50),
    unmappedUsers,
  }
}
