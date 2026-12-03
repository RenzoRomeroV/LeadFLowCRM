/**
 * A Captador search is a job: every chosen rubro × district (combos), run one
 * Google query at a time from a cursor (next_index). Processed by the search
 * request itself (after()) and by the cron every minute; a short lock
 * (locked_until) keeps two runs off the same job, and the place_id upsert is
 * the backstop. Stops as "capped" at the monthly Google cap.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { comboQuery, type Combo } from './combos'
import { PlacesError, searchPlaces, toProspectFields, type PlacesPlace, type ProspectFields } from './places'
import { districtFromAddress, findDistrict, type DistrictRef } from './ubigeo'
import { monthlyPagesUsed } from './usage'

const LOCK_MS = 90_000

export interface ImportCounts {
  found: number
  inserted: number
  whatsapp: number
  calls: number
  existingContacts: number
  optedOut: number
  duplicates: number
}

/** Lima and Callao are one metro area: a Lima search may bring Callao. */
const METRO: Record<string, string> = { Callao: 'Lima' }
const metro = (department: string) => METRO[department] ?? department

/** The address puts the business in another department than the search. */
function outOfArea(actual: DistrictRef | null, searched: DistrictRef | null): boolean {
  return !!actual && !!searched && metro(actual.department) !== metro(searched.department)
}

/** Contacts may store a Peruvian number with or without the 51 prefix. */
function phoneVariants(normalized: string): string[] {
  return normalized.startsWith('51') ? [normalized, normalized.slice(2)] : [normalized]
}

/**
 * Stores what Google found for one combo. Known places, CRM contacts,
 * opted-out phones and phones already in the list never become sendable.
 */
export async function importPlaces(
  db: SupabaseClient,
  args: { accountId: string; searchId: string; combo: Combo | null; places: PlacesPlace[] },
): Promise<ImportCounts> {
  const byPlace = new Map<string, ProspectFields>()
  for (const place of args.places) {
    const row = toProspectFields(place)
    if (row && !byPlace.has(row.place_id)) byPlace.set(row.place_id, row)
  }
  const rows = [...byPlace.values()]
  const counts: ImportCounts = { found: rows.length, inserted: 0, whatsapp: 0, calls: 0, existingContacts: 0, optedOut: 0, duplicates: 0 }
  if (!rows.length) return counts

  const known = new Set<string>()
  const { data: stored } = await db
    .from('prospects')
    .select('place_id')
    .eq('account_id', args.accountId)
    .in('place_id', rows.map((r) => r.place_id))
  for (const r of (stored ?? []) as { place_id: string }[]) known.add(r.place_id)
  const fresh = rows.filter((r) => !known.has(r.place_id))

  const phones = fresh.flatMap((r) => (r.phone_normalized ? phoneVariants(r.phone_normalized) : []))
  const contactPhones = new Set<string>()
  const optedOut = new Set<string>()
  const takenPhones = new Set<string>()
  if (phones.length) {
    const [{ data: contacts }, { data: optOuts }, { data: listed }] = await Promise.all([
      db.from('contacts').select('phone_normalized').eq('account_id', args.accountId).in('phone_normalized', phones),
      db.from('prospect_opt_outs').select('phone_normalized').eq('account_id', args.accountId).in('phone_normalized', phones),
      db.from('prospects').select('phone_normalized').eq('account_id', args.accountId).in('phone_normalized', phones),
    ])
    for (const c of (contacts ?? []) as { phone_normalized: string }[]) contactPhones.add(c.phone_normalized)
    for (const o of (optOuts ?? []) as { phone_normalized: string }[]) optedOut.add(o.phone_normalized)
    for (const s of (listed ?? []) as { phone_normalized: string | null }[]) if (s.phone_normalized) takenPhones.add(s.phone_normalized)
  }
  const matches = (set: Set<string>, normalized: string | null) => !!normalized && phoneVariants(normalized).some((v) => set.has(v))

  const searched = args.combo ? findDistrict(args.combo.ubigeo) : null
  const toInsert = fresh.map((r) => {
    const actual = districtFromAddress(r.address, searched)
    // No phone: nobody can call or write to it — keep it off both lists.
    // Out of area: Google returned a business far from what was searched.
    const discardReason = !r.phone_normalized
      ? 'no_phone'
      : outOfArea(actual, searched)
        ? 'out_of_area'
        : takenPhones.has(r.phone_normalized)
          ? 'duplicate_phone'
          : null
    const status = matches(optedOut, r.phone_normalized)
      ? 'opted_out'
      : matches(contactPhones, r.phone_normalized)
        ? 'existing_contact'
        : discardReason
          ? 'discarded'
          : 'new'
    if (r.phone_normalized) takenPhones.add(r.phone_normalized)
    return {
      ...r,
      account_id: args.accountId,
      search_id: args.searchId,
      rubro: args.combo?.rubro ?? null,
      ubigeo: actual?.code ?? args.combo?.ubigeo ?? null,
      district: actual?.district ?? args.combo?.district ?? null,
      status,
      error: status === 'discarded' ? discardReason : null,
      call_status: r.route === 'calls' && status === 'new' ? 'pending' : null,
    }
  })
  const { error } = await db
    .from('prospects')
    .upsert(toInsert, { onConflict: 'account_id,place_id', ignoreDuplicates: true })
  if (error) throw new Error(error.message)

  const fresh_ = toInsert.filter((r) => r.status === 'new')
  counts.inserted = toInsert.length
  counts.whatsapp = fresh_.filter((r) => r.route === 'whatsapp').length
  counts.calls = fresh_.filter((r) => r.route === 'calls').length
  counts.existingContacts = toInsert.filter((r) => r.status === 'existing_contact').length
  counts.optedOut = toInsert.filter((r) => r.status === 'opted_out').length
  counts.duplicates = rows.length - fresh.length + toInsert.filter((r) => r.status === 'discarded').length
  return counts
}

interface JobRow {
  id: string
  account_id: string
  status: string
  combos: Combo[]
  next_index: number
  pages_fetched: number
  found_count: number
  new_whatsapp: number
  new_calls: number
  existing_contacts: number
  opted_out: number
  duplicates: number
}

export interface JobOptions {
  apiKey: string
  cap: number
  budgetMs: number
  now: Date
  fetchImpl?: typeof fetch
}

export async function processSearchJob(
  db: SupabaseClient,
  searchId: string,
  opts: JobOptions,
): Promise<{ claimed: boolean; status: string | null; processed: number }> {
  const started = Date.now()
  const lockIso = new Date(started).toISOString()
  const { data: claimed } = await db
    .from('prospect_searches')
    .update({ status: 'running', locked_until: new Date(started + LOCK_MS).toISOString() })
    .eq('id', searchId)
    .in('status', ['queued', 'running'])
    .or(`locked_until.is.null,locked_until.lt.${lockIso}`)
    .select('*')
  const job = ((claimed ?? []) as JobRow[])[0]
  if (!job) return { claimed: false, status: null, processed: 0 }

  const combos = Array.isArray(job.combos) ? job.combos : []
  const state = {
    next_index: job.next_index ?? 0,
    pages_fetched: job.pages_fetched ?? 0,
    found_count: job.found_count ?? 0,
    new_whatsapp: job.new_whatsapp ?? 0,
    new_calls: job.new_calls ?? 0,
    existing_contacts: job.existing_contacts ?? 0,
    opted_out: job.opted_out ?? 0,
    duplicates: job.duplicates ?? 0,
  }
  const save = (patch: Record<string, unknown> = {}) =>
    db.from('prospect_searches').update({ ...state, ...patch }).eq('id', searchId)
  const finish = async (status: 'done' | 'capped' | 'failed', error: string | null = null) => {
    await save({ status, error, locked_until: null, finished_at: new Date().toISOString() })
    return { claimed: true, status, processed }
  }

  let processed = 0
  while (state.next_index < combos.length) {
    if (Date.now() - started >= opts.budgetMs) {
      await save({ locked_until: null }) // yield: the next run resumes here
      return { claimed: true, status: 'running', processed }
    }
    const left = opts.cap - (await monthlyPagesUsed(db, job.account_id, opts.now))
    if (left <= 0) return finish('capped')
    const combo = combos[state.next_index]!

    let result: Awaited<ReturnType<typeof searchPlaces>>
    try {
      result = await searchPlaces({
        apiKey: opts.apiKey,
        textQuery: comboQuery(combo),
        maxPages: Math.min(3, left) as 1 | 2 | 3,
        fetchImpl: opts.fetchImpl,
      })
    } catch (err) {
      const status = err instanceof PlacesError ? err.status : 0
      const message = err instanceof Error ? err.message : String(err)
      if (status === 401 || status === 403) return finish('failed', message)
      if (status === 400) {
        // That one query is invalid (odd rubro text): skip it, keep going.
        state.next_index++
        continue
      }
      console.error('[prospecting] Google search failed, will retry:', message)
      await save({ locked_until: null })
      return { claimed: true, status: 'running', processed }
    }

    const counts = await importPlaces(db, { accountId: job.account_id, searchId, combo, places: result.places })
    state.next_index++
    state.pages_fetched += result.pagesFetched
    state.found_count += counts.found
    state.new_whatsapp += counts.whatsapp
    state.new_calls += counts.calls
    state.existing_contacts += counts.existingContacts
    state.opted_out += counts.optedOut
    state.duplicates += counts.duplicates
    processed++
    await save()
  }
  return finish('done')
}

/** Cron: keep pending searches moving, oldest first, within a time budget. */
export async function processPendingSearches(
  db: SupabaseClient,
  opts: JobOptions,
): Promise<{ jobs: number }> {
  const started = Date.now()
  const { data } = await db
    .from('prospect_searches')
    .select('id')
    .in('status', ['queued', 'running'])
    .order('created_at', { ascending: true })
    .limit(5)
  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id)
  for (const id of ids) {
    const budgetMs = opts.budgetMs - (Date.now() - started)
    if (budgetMs <= 0) break
    try {
      await processSearchJob(db, id, { ...opts, budgetMs })
    } catch (err) {
      console.error(`[prospecting] search job ${id} failed:`, err)
    }
  }
  return { jobs: ids.length }
}
