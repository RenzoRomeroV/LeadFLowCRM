import { describe, expect, it } from 'vitest'
import { districtStats } from './district-stats'

const row = (ubigeo: string | null, district: string | null, status: string, lat: number | null, lng: number | null, sent = false) => ({
  ubigeo,
  district,
  status,
  lat,
  lng,
  sent_at: sent ? '2026-12-03T15:00:00Z' : null,
  call_status: null as string | null,
})

describe('districtStats', () => {
  it('groups by district with funnel counts and the mean location, most found first', () => {
    const out = districtStats([
      row('150102', 'Ancon', 'new', -11.77, -77.17),
      row('150102', 'Ancon', 'sent', -11.79, -77.19, true),
      row('150102', 'Ancon', 'interested', null, null, true),
      row('150117', 'Los Olivos', 'replied', -11.99, -77.07, true),
    ])
    expect(out).toEqual([
      { ubigeo: '150102', district: 'Ancon', found: 3, sent: 2, replied: 1, interested: 1, lat: -11.78, lng: -77.18 },
      { ubigeo: '150117', district: 'Los Olivos', found: 1, sent: 1, replied: 1, interested: 0, lat: -11.99, lng: -77.07 },
    ])
  })

  // Seen in production: a clinic in Catacaos (Piura) from a Lima search kept
  // the map zoomed out to all of Peru even after it was discarded.
  it('leaves out businesses discarded as outside the searched area', () => {
    const out = districtStats([
      { ...row('200105', 'Catacaos', 'discarded', -5.27, -80.68), error: 'out_of_area' },
      { ...row('150122', 'Miraflores', 'discarded', -12.12, -77.03), error: 'duplicate_phone' },
    ])
    expect(out.map((d) => d.district)).toEqual(['Miraflores'])
  })

  it('counts call-list interest too, and keeps districts without coordinates (no point on the map)', () => {
    const r = { ...row('150110', 'Comas', 'interested', null, null), call_status: 'interested' }
    expect(districtStats([r])).toEqual([
      { ubigeo: '150110', district: 'Comas', found: 1, sent: 0, replied: 0, interested: 1, lat: null, lng: null },
    ])
  })

  it('leaves out prospects found before districts were recorded', () => {
    expect(districtStats([row(null, null, 'new', -12, -77)])).toEqual([])
  })
})
