/** Shared shapes for the Captador de Clientes UI. */
export interface ProspectRow {
  id: string
  name: string
  category: string | null
  address: string | null
  phone_raw: string | null
  phone_e164: string | null
  phone_kind: 'mobile' | 'landline' | 'none'
  website: string | null
  rating: number | null
  reviews_count: number | null
  google_maps_url: string | null
  opening_hours_text: string | null
  offer: 'web' | 'automation'
  route: 'whatsapp' | 'calls'
  status: string
  campaign_id: string | null
  sent_at: string | null
  error: string | null
  call_status: string | null
  call_notes: string | null
  call_back_at: string | null
  called_at: string | null
  created_at: string
  rubro: string | null
  ubigeo: string | null
  district: string | null
  lat: number | null
  lng: number | null
}

export interface TemplateRow {
  name: string
  language: string
  status: string
  category: string
  body_text: string
  buttons: { type: string; text?: string }[] | null
}

export const PROSPECT_COLUMNS =
  'id, name, category, address, phone_raw, phone_e164, phone_kind, website, rating, reviews_count, google_maps_url, opening_hours_text, offer, route, status, campaign_id, sent_at, error, call_status, call_notes, call_back_at, called_at, created_at, rubro, ubigeo, district, lat, lng'

/** Rows shown per "Ver más" step in long lists. */
export const PAGE_SIZE = 50

/** The district options present in a list, for the filter (sorted by name). */
export function districtOptions(rows: { ubigeo: string | null; district: string | null }[]): { ubigeo: string; district: string }[] {
  const seen = new Map<string, string>()
  for (const r of rows) if (r.ubigeo && !seen.has(r.ubigeo)) seen.set(r.ubigeo, r.district ?? r.ubigeo)
  return [...seen.entries()].map(([ubigeo, district]) => ({ ubigeo, district })).sort((a, b) => a.district.localeCompare(b.district))
}

/** JSON request; throws an Error with the server's `error` code on failure. */
export async function apiJson<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? 'GET',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`) as Error & { status?: number; data?: unknown }
    err.status = res.status
    err.data = data
    throw err
  }
  return data as T
}
