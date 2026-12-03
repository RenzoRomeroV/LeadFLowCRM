/**
 * Google Places API (New) Text Search → prospect rows. Server only: the key
 * never reaches the browser. Each page (≤ 20 results) is one billed request,
 * so callers cap `maxPages` and count `pagesFetched`.
 */
import { classifyPeruPhone, type PhoneKind } from './phone'
import { decideOffer, type ProspectOffer, type ProspectRoute } from './offer'

const SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText'

// Only the fields we use — phone/website/rating are the costly SKU, so
// nothing else is requested.
export const PLACES_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.primaryTypeDisplayName',
  'places.formattedAddress',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.websiteUri',
  'places.rating',
  'places.userRatingCount',
  'places.businessStatus',
  'places.googleMapsUri',
  'places.regularOpeningHours.weekdayDescriptions',
  // Same SKU as the fields above: the district map costs nothing extra.
  'places.location',
  'nextPageToken',
].join(',')

export interface PlacesPlace {
  id: string
  displayName?: { text?: string }
  primaryTypeDisplayName?: { text?: string }
  formattedAddress?: string
  nationalPhoneNumber?: string
  internationalPhoneNumber?: string
  websiteUri?: string
  rating?: number
  userRatingCount?: number
  businessStatus?: string
  googleMapsUri?: string
  regularOpeningHours?: { weekdayDescriptions?: string[] }
  location?: { latitude?: number; longitude?: number }
}

export class PlacesError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'PlacesError'
    this.status = status
  }
}

export async function searchPlaces(args: {
  apiKey: string
  textQuery: string
  maxPages: 1 | 2 | 3
  fetchImpl?: typeof fetch
}): Promise<{ places: PlacesPlace[]; pagesFetched: number }> {
  const doFetch = args.fetchImpl ?? fetch
  const places: PlacesPlace[] = []
  let pageToken: string | undefined
  let pagesFetched = 0
  do {
    const res = await doFetch(SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': args.apiKey,
        'X-Goog-FieldMask': PLACES_FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: args.textQuery,
        languageCode: 'es',
        regionCode: 'PE',
        pageSize: 20,
        ...(pageToken ? { pageToken } : {}),
      }),
    })
    pagesFetched++
    const data = (await res.json().catch(() => null)) as
      | { places?: PlacesPlace[]; nextPageToken?: string; error?: { message?: string } }
      | null
    if (!res.ok) throw new PlacesError(res.status, data?.error?.message || `Google Places error ${res.status}`)
    places.push(...(data?.places ?? []))
    pageToken = data?.nextPageToken
  } while (pageToken && pagesFetched < args.maxPages)
  return { places, pagesFetched }
}

export interface ProspectFields {
  place_id: string
  name: string
  category: string | null
  address: string | null
  phone_raw: string | null
  phone_e164: string | null
  phone_normalized: string | null
  phone_kind: PhoneKind
  website: string | null
  rating: number | null
  reviews_count: number | null
  google_maps_url: string | null
  business_status: string | null
  opening_hours_text: string | null
  offer: ProspectOffer
  route: ProspectRoute
  lat: number | null
  lng: number | null
}

/** null for a business that is not operating (closed, temporarily closed). */
export function toProspectFields(place: PlacesPlace): ProspectFields | null {
  if (place.businessStatus && place.businessStatus !== 'OPERATIONAL') return null
  const phone = classifyPeruPhone(place.internationalPhoneNumber ?? null, place.nationalPhoneNumber ?? null)
  const website = place.websiteUri?.trim() || null
  const rating = typeof place.rating === 'number' ? place.rating : null
  const reviews = typeof place.userRatingCount === 'number' ? place.userRatingCount : null
  const decided = decideOffer({ website, rating, reviews })
  const hours = place.regularOpeningHours?.weekdayDescriptions ?? []
  return {
    place_id: place.id,
    name: place.displayName?.text?.trim() || '—',
    category: place.primaryTypeDisplayName?.text ?? null,
    address: place.formattedAddress ?? null,
    phone_raw: place.internationalPhoneNumber ?? place.nationalPhoneNumber ?? null,
    phone_e164: phone.e164,
    phone_normalized: phone.normalized,
    phone_kind: phone.kind,
    website,
    rating,
    reviews_count: reviews,
    google_maps_url: place.googleMapsUri ?? null,
    business_status: place.businessStatus ?? null,
    opening_hours_text: hours.length ? hours.join(' · ') : null,
    offer: decided.offer,
    // Only a mobile can get WhatsApp; landlines (and no phone) go to calls.
    route: phone.kind === 'mobile' ? decided.route : 'calls',
    lat: typeof place.location?.latitude === 'number' ? place.location.latitude : null,
    lng: typeof place.location?.longitude === 'number' ? place.location.longitude : null,
  }
}
