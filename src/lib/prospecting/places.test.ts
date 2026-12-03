import { describe, expect, it, vi } from 'vitest'
import { PLACES_FIELD_MASK, PlacesError, searchPlaces, toProspectFields, type PlacesPlace } from './places'

function fakeFetch(pages: { places: Partial<PlacesPlace>[]; nextPageToken?: string }[]) {
  let i = 0
  return vi.fn(async () => new Response(JSON.stringify(pages[i++] ?? { places: [] }), { status: 200 }))
}

describe('searchPlaces', () => {
  it('follows nextPageToken up to maxPages, with the key and the field mask', async () => {
    const fetchImpl = fakeFetch([
      { places: [{ id: 'a' }], nextPageToken: 't1' },
      { places: [{ id: 'b' }], nextPageToken: 't2' },
      { places: [{ id: 'c' }] },
    ])
    const out = await searchPlaces({ apiKey: 'k', textQuery: 'barberías en Miraflores, Perú', maxPages: 2, fetchImpl })
    expect(out.pagesFetched).toBe(2)
    expect(out.places.map((p) => p.id)).toEqual(['a', 'b'])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const [url, init] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit]
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText')
    const headers = init.headers as Record<string, string>
    expect(headers['X-Goog-Api-Key']).toBe('k')
    expect(headers['X-Goog-FieldMask']).toBe(PLACES_FIELD_MASK)
    expect(JSON.parse(init.body as string)).toMatchObject({
      textQuery: 'barberías en Miraflores, Perú',
      languageCode: 'es',
      regionCode: 'PE',
      pageSize: 20,
      pageToken: 't1',
    })
  })

  it('stops early when Google has no more pages', async () => {
    const fetchImpl = fakeFetch([{ places: [{ id: 'a' }] }])
    const out = await searchPlaces({ apiKey: 'k', textQuery: 'x', maxPages: 3, fetchImpl })
    expect(out.pagesFetched).toBe(1)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('throws PlacesError with Google’s status and message', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'API not enabled' } }), {
          status: 403,
        }),
    )
    await expect(searchPlaces({ apiKey: 'k', textQuery: 'x', maxPages: 1, fetchImpl })).rejects.toMatchObject({
      name: 'PlacesError',
      status: 403,
      message: 'API not enabled',
    })
    expect(new PlacesError(400, 'x')).toBeInstanceOf(Error)
  })
})

describe('toProspectFields', () => {
  const base: PlacesPlace = {
    id: 'place-1',
    displayName: { text: 'Barbería MIL Hair Concept' },
    primaryTypeDisplayName: { text: 'Barbería' },
    formattedAddress: 'Av. Larco 123, Miraflores',
    nationalPhoneNumber: '906 804 005',
    internationalPhoneNumber: '+51 906 804 005',
    rating: 5,
    userRatingCount: 582,
    businessStatus: 'OPERATIONAL',
    googleMapsUri: 'https://maps.google.com/?cid=1',
    regularOpeningHours: { weekdayDescriptions: ['lunes: 9:00–20:00', 'martes: 9:00–20:00'] },
  }

  it('maps a place to a prospect row with its phone kind and offer', () => {
    expect(toProspectFields(base)).toEqual({
      place_id: 'place-1',
      name: 'Barbería MIL Hair Concept',
      category: 'Barbería',
      address: 'Av. Larco 123, Miraflores',
      phone_raw: '+51 906 804 005',
      phone_e164: '+51906804005',
      phone_normalized: '51906804005',
      phone_kind: 'mobile',
      website: null,
      rating: 5,
      reviews_count: 582,
      google_maps_url: 'https://maps.google.com/?cid=1',
      business_status: 'OPERATIONAL',
      opening_hours_text: 'lunes: 9:00–20:00 · martes: 9:00–20:00',
      offer: 'web',
      route: 'whatsapp',
      lat: null,
      lng: null,
    })
  })

  it('keeps Google’s location for the district map', () => {
    expect(toProspectFields({ ...base, location: { latitude: -11.99, longitude: -77.07 } })).toMatchObject({ lat: -11.99, lng: -77.07 })
    expect(toProspectFields(base)).toMatchObject({ lat: null, lng: null })
    expect(PLACES_FIELD_MASK).toContain('places.location')
  })

  it('routes every mobile to WhatsApp, even with a website and a low rating', () => {
    const row = toProspectFields({ ...base, websiteUri: 'https://x.pe', rating: 3.1, userRatingCount: 4 })
    expect(row).toMatchObject({ phone_kind: 'mobile', offer: 'automation', route: 'whatsapp' })
  })

  it('routes a landline to calls', () => {
    const row = toProspectFields({ ...base, internationalPhoneNumber: '+51 1 4455667', nationalPhoneNumber: '(01) 4455667' })
    expect(row).toMatchObject({ phone_kind: 'landline', route: 'calls' })
  })

  it('skips businesses that are not operating', () => {
    expect(toProspectFields({ ...base, businessStatus: 'CLOSED_TEMPORARILY' })).toBeNull()
  })
})
