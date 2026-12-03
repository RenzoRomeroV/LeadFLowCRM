/** Captador results per district, for the map and the ranked list. */
export interface DistrictStatRow {
  ubigeo: string | null
  district: string | null
  status: string
  call_status: string | null
  sent_at: string | null
  lat: number | null
  lng: number | null
  error?: string | null
}

export interface DistrictStat {
  ubigeo: string
  district: string
  found: number
  sent: number
  replied: number
  interested: number
  /** Mean of the district's geolocated businesses; null when none has one. */
  lat: number | null
  lng: number | null
}

const ANSWERED = ['replied', 'interested', 'not_interested']
const round = (n: number) => Math.round(n * 1e5) / 1e5

export function districtStats(rows: DistrictStatRow[]): DistrictStat[] {
  const acc = new Map<string, DistrictStat & { sumLat: number; sumLng: number; geo: number }>()
  for (const r of rows) {
    // Google returned it far from the search: not a prospect of this area.
    if (!r.ubigeo || r.error === 'out_of_area') continue
    const s =
      acc.get(r.ubigeo) ??
      { ubigeo: r.ubigeo, district: r.district ?? r.ubigeo, found: 0, sent: 0, replied: 0, interested: 0, lat: null, lng: null, sumLat: 0, sumLng: 0, geo: 0 }
    s.found++
    if (r.sent_at) {
      s.sent++
      if (ANSWERED.includes(r.status)) s.replied++
    }
    if (r.status === 'interested' || r.call_status === 'interested') s.interested++
    if (typeof r.lat === 'number' && typeof r.lng === 'number') {
      s.sumLat += r.lat
      s.sumLng += r.lng
      s.geo++
    }
    acc.set(r.ubigeo, s)
  }
  return [...acc.values()]
    .map(({ sumLat, sumLng, geo, ...s }) => ({ ...s, lat: geo ? round(sumLat / geo) : null, lng: geo ? round(sumLng / geo) : null }))
    .sort((a, b) => b.found - a.found)
}
