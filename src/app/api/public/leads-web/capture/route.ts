import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '../admin-client'
import { checkRateLimit, rateLimitResponse, getClientIp, RATE_LIMITS } from '@/lib/rate-limit'
import { landingCorsHeaders } from '@/lib/public-api/landing-cors'
import { normalizeLandingPhone } from '@/lib/phone/normalize-landing-phone'
import { findExistingContact, isUniqueViolation } from '@/lib/contacts/dedupe'
import { resolveImportTagIds, assignImportedContactTags } from '@/lib/contacts/resolve-import-tags'
import { DEFAULT_PIPELINE_STAGES } from '@/lib/pipelines/default-stages'
import { getT } from '@/lib/i18n/translate'
import { findLeadsWebAccount, resolveLandingCors } from '@/lib/leads-web/account'
import { linkLeadToVisitor } from '@/lib/site-tracking/link-lead'
import { isUuid } from '@/lib/site-tracking/payload'

const t = getT('Api')
const pipelinesT = getT('Pipelines')

export const maxDuration = 30

// Field caps — ported from the old LeadFlow backend's
// ProjectLeadRequest, which bounded every field for the same reason:
// this endpoint is unauthenticated, so nothing else stops a scripted
// caller from sending multi-megabyte strings.
const MAX_PROJECT_LEN = 100
const MAX_NAME_LEN = 200
const MAX_PHONE_LEN = 30
const MAX_EMAIL_LEN = 255
const MAX_AI_FIELD_LEN = 4000
const MAX_SOURCE_PAGE_LEN = 200
const MAX_TRANSCRIPT_ITEMS = 100
const MAX_TRANSCRIPT_FROM_LEN = 50
const MAX_TRANSCRIPT_TEXT_LEN = 2000

interface CaptureBody {
  project?: unknown
  name?: unknown
  phone?: unknown
  email?: unknown
  transcript?: unknown
  ai_problem?: unknown
  ai_proposed_idea?: unknown
  wants_meeting?: unknown
  source_page?: unknown
  /** Honeypot — the real landing clients' hidden "website" field. A
   *  real visitor never fills it; checked AFTER required-field
   *  validation so a scraper can't tell the trap exists from a
   *  minimal, otherwise-invalid probe request. */
  website?: unknown
  /** Tracking Solmit etapa 2: the site's `slm_vid` / `slm_sid` ids, so
   *  the lead is joined to the visitor's recorded visits. Optional; only
   *  solmitsac.net sends them, and an invalid value is ignored. */
  visitor_id?: unknown
  session_id?: unknown
}

interface TranscriptMessage {
  from: string
  text: string
}

function sanitizeTranscript(raw: unknown): TranscriptMessage[] {
  if (!Array.isArray(raw)) return []
  const out: TranscriptMessage[] = []
  for (const item of raw) {
    if (out.length >= MAX_TRANSCRIPT_ITEMS) break
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const from = typeof record.from === 'string' ? record.from.slice(0, MAX_TRANSCRIPT_FROM_LEN) : ''
    const text = typeof record.text === 'string' ? record.text.slice(0, MAX_TRANSCRIPT_TEXT_LEN) : ''
    if (!from && !text) continue
    out.push({ from, text })
  }
  return out
}

/**
 * POST /api/public/leads-web/capture  (unauthenticated)
 *
 * Captures a landing-page chatbot's lead (name/phone/email/product +
 * transcript). Tagging and Pipeline/Deal creation happen here,
 * synchronously, keyed off the normalized phone — never by parsing a
 * later WhatsApp message (RQ2026-1002 design doc). A lead is never
 * silently dropped: the `landing_leads` row is written FIRST, before
 * any contact/tag/pipeline enrichment, so a failure partway through
 * enrichment still leaves a real, followable-up-on record.
 *
 * Threat model note: the CORS allowlist + honeypot + per-IP rate limit
 * below only stop a browser or a casual scraper — a scripted caller
 * can set any `Origin` header it likes and rotate `X-Real-IP`/
 * `X-Forwarded-For`. There is no stronger authentication here by
 * design (no per-landing secret) because the caller is an anonymous
 * site visitor's own browser; this mirrors the old LeadFlow backend's
 * own exposure on the same endpoint shape.
 */
export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  const corsHeaders = resolveLandingCors(origin, landingCorsHeaders)
  if (!corsHeaders) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  const ip = getClientIp(request)
  const limit = checkRateLimit(`leads-web-capture:${ip}`, RATE_LIMITS.leadsWebCapture)
  if (!limit.success) {
    const res = rateLimitResponse(limit)
    applyCors(res, corsHeaders)
    return res
  }

  const body = (await request.json().catch(() => null)) as CaptureBody | null
  if (!body || typeof body !== 'object') {
    return jsonWithCors({ error: t('leadsWeb.invalidBody') }, 400, corsHeaders)
  }

  const project = typeof body.project === 'string' ? body.project.trim().slice(0, MAX_PROJECT_LEN) : ''
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, MAX_NAME_LEN) : ''
  const rawPhone = typeof body.phone === 'string' ? body.phone.trim().slice(0, MAX_PHONE_LEN) : ''
  if (!project || !name || !rawPhone) {
    return jsonWithCors({ error: t('leadsWeb.invalidBody') }, 400, corsHeaders)
  }

  // Honeypot, checked only once the request otherwise looks like a
  // genuine submission — see the threat-model note on `website` above.
  if (typeof body.website === 'string' && body.website.trim()) {
    return jsonWithCors({ ok: true }, 200, corsHeaders)
  }

  const email = typeof body.email === 'string' ? body.email.trim().slice(0, MAX_EMAIL_LEN) || null : null
  const transcript = sanitizeTranscript(body.transcript)
  const aiProblem = typeof body.ai_problem === 'string' ? body.ai_problem.slice(0, MAX_AI_FIELD_LEN) : null
  const aiProposedIdea =
    typeof body.ai_proposed_idea === 'string' ? body.ai_proposed_idea.slice(0, MAX_AI_FIELD_LEN) : null
  const wantsMeeting = body.wants_meeting === true
  const sourcePage = typeof body.source_page === 'string' ? body.source_page.slice(0, MAX_SOURCE_PAGE_LEN) : null
  const userAgent = request.headers.get('user-agent')
  const visitorId = isUuid(body.visitor_id) ? body.visitor_id.toLowerCase() : null
  const sessionId = isUuid(body.session_id) ? body.session_id.toLowerCase() : null

  const db = supabaseAdmin()

  const { data: accountRow, error: accountErr } = await findLeadsWebAccount(db)

  if (accountErr) {
    console.error('[leads-web capture] account lookup failed:', accountErr)
    return jsonWithCors({ error: t('common.internalServerError') }, 500, corsHeaders)
  }
  if (!accountRow) {
    console.error('[leads-web capture] no account configured yet — lead dropped')
    return jsonWithCors({ error: t('common.internalServerError') }, 500, corsHeaders)
  }

  const accountId = accountRow.id as string
  const ownerUserId = accountRow.owner_user_id as string

  // Written FIRST, before any enrichment — a lead that was actually
  // received must never be lost just because a later step (contact
  // dedup, tag, pipeline, deal) throws, times out, or the function
  // itself gets killed mid-request.
  const leadPayload = {
    account_id: accountId,
    contact_id: null,
    project,
    name,
    phone: rawPhone,
    email,
    transcript,
    ai_problem: aiProblem,
    ai_proposed_idea: aiProposedIdea,
    wants_meeting: wantsMeeting,
    source_page: sourcePage,
    ip_address: ip,
    user_agent: userAgent,
  }
  const trackingIds = {
    ...(visitorId ? { visitor_id: visitorId } : {}),
    ...(sessionId ? { session_id: sessionId } : {}),
  }
  const hasTrackingIds = Object.keys(trackingIds).length > 0

  let { data: leadRow, error: leadInsertErr } = await db
    .from('landing_leads')
    .insert({ ...leadPayload, ...trackingIds })
    .select('id')
    .single()

  // The tracking columns come from migration 103. If they are not there
  // yet (code deployed first), store the lead without them rather than
  // lose it.
  if (leadInsertErr && hasTrackingIds && isMissingColumnError(leadInsertErr)) {
    console.warn('[leads-web capture] landing_leads has no tracking columns yet — saving lead without them')
    ;({ data: leadRow, error: leadInsertErr } = await db
      .from('landing_leads')
      .insert(leadPayload)
      .select('id')
      .single())
  }

  if (leadInsertErr || !leadRow) {
    console.error('[leads-web capture] landing_leads insert failed:', leadInsertErr)
    return jsonWithCors({ error: t('common.internalServerError') }, 500, corsHeaders)
  }

  if (visitorId) {
    await linkLeadToVisitor(db, { accountId, leadId: leadRow.id, visitorId, sessionId, name })
  }

  let contactId: string | null = null
  let pipelineMatched = false
  const normalizedPhone = normalizeLandingPhone(rawPhone)
  if (normalizedPhone) {
    try {
      contactId = await findOrCreateContactForCapture(db, accountId, ownerUserId, normalizedPhone, name, email)
    } catch (err) {
      console.error('[leads-web capture] contact resolution failed:', err)
    }
  }

  if (contactId) {
    const { error: linkErr } = await db
      .from('landing_leads')
      .update({ contact_id: contactId })
      .eq('id', leadRow.id)
    if (linkErr) {
      console.error('[leads-web capture] failed to link lead to contact:', linkErr)
    }

    try {
      const { tagIdByKey } = await resolveImportTagIds(db, {
        accountId,
        userId: ownerUserId,
        tagNames: [project],
        canCreateTags: true,
      })
      const tagId = tagIdByKey.get(project.toLowerCase())
      if (tagId) {
        await assignImportedContactTags(db, [{ contactId, tagNames: [project] }], tagIdByKey)
        await createDealIfMissing(db, accountId, ownerUserId, contactId, project, name)
        pipelineMatched = true
      }
    } catch (err) {
      console.error('[leads-web capture] tag/pipeline/deal step failed:', err)
    }
  }

  // `lead_id` / `pipeline_matched` keep the old LeadFlow
  // /api/v1/comercial/public/project-lead response shape (same handler).
  return jsonWithCors(
    { ok: true, lead_id: leadRow.id, pipeline_matched: pipelineMatched },
    200,
    corsHeaders,
  )
}

export async function OPTIONS(request: Request) {
  const headers = landingCorsHeaders(request.headers.get('origin'))
  if (!headers) return new NextResponse(null, { status: 403 })
  return new NextResponse(null, { status: 204, headers })
}

/** Postgres "undefined column" or PostgREST "column not in schema cache". */
function isMissingColumnError(err: { code?: string } | null): boolean {
  return err?.code === '42703' || err?.code === 'PGRST204'
}

function jsonWithCors(body: unknown, status: number, corsHeaders: Record<string, string>): NextResponse {
  const res = NextResponse.json(body, { status })
  applyCors(res, corsHeaders)
  return res
}

function applyCors(res: NextResponse, corsHeaders: Record<string, string>): void {
  for (const [key, value] of Object.entries(corsHeaders)) res.headers.set(key, value)
}

async function findOrCreateContactForCapture(
  db: SupabaseClient,
  accountId: string,
  ownerUserId: string,
  normalizedPhone: string,
  name: string,
  email: string | null,
): Promise<string> {
  const existing = await findExistingContact(db, accountId, normalizedPhone)
  if (existing) return existing.id

  const { data: created, error } = await db
    .from('contacts')
    .insert({ account_id: accountId, user_id: ownerUserId, phone: normalizedPhone, name, email })
    .select('id')
    .single()

  if (error) {
    // Lost a race against a concurrent capture for the same phone —
    // re-resolve instead of failing the whole request.
    if (isUniqueViolation(error)) {
      const raced = await findExistingContact(db, accountId, normalizedPhone)
      if (raced) return raced.id
    }
    throw error
  }
  return created.id
}

/**
 * Find a Pipeline matching `project` (case-insensitive), auto-creating
 * it with the default 5 stages if none exists yet, then create a Deal
 * in its lowest-position stage — unless one already exists for this
 * contact+pipeline.
 *
 * Pipeline creation is claimed atomically via the unique index on
 * `pipelines(account_id, lower(name))` (088): a lost race (two
 * concurrent first-time captures for the same brand-new product)
 * re-resolves the winner instead of leaving two identical pipelines.
 *
 * Known, accepted race (matches the old LeadFlow backend's own
 * exposure, never solved there either): two near-simultaneous captures
 * for the same contact+EXISTING-pipeline could both pass the "no
 * existing deal" check before either insert lands, producing two
 * Deals. A DB-level unique constraint on (contact_id, pipeline_id)
 * would prevent it but would also block the legitimate case of a
 * repeat customer getting a second Deal in the same pipeline later —
 * out of scope for this narrow capture race.
 */
async function createDealIfMissing(
  db: SupabaseClient,
  accountId: string,
  ownerUserId: string,
  contactId: string,
  project: string,
  dealTitle: string,
): Promise<void> {
  const { data: pipelines } = await db
    .from('pipelines')
    .select('id, name')
    .eq('account_id', accountId)
    .order('created_at', { ascending: true })

  let pipeline = (pipelines ?? []).find(
    (p: { name: string }) => p.name.toLowerCase() === project.toLowerCase(),
  ) as { id: string; name: string } | undefined

  if (!pipeline) {
    const { data: createdPipeline, error: pipelineErr } = await db
      .from('pipelines')
      .insert({ account_id: accountId, user_id: ownerUserId, name: project })
      .select('id, name')
      .single()

    if (pipelineErr) {
      if (isUniqueViolation(pipelineErr)) {
        // Lost the race to create this pipeline — re-resolve the
        // winner rather than creating a second, duplicate one.
        const { data: raced } = await db
          .from('pipelines')
          .select('id, name')
          .eq('account_id', accountId)
          .ilike('name', project)
          .limit(1)
          .maybeSingle()
        if (!raced) {
          console.error('[leads-web capture] pipeline race recovery found nothing:', pipelineErr)
          return
        }
        pipeline = raced
      } else {
        console.error('[leads-web capture] pipeline auto-create failed:', pipelineErr)
        return
      }
    } else if (!createdPipeline) {
      console.error('[leads-web capture] pipeline auto-create returned no row')
      return
    } else {
      pipeline = createdPipeline
      const stagesPayload = DEFAULT_PIPELINE_STAGES.map((s) => ({
        pipeline_id: pipeline!.id,
        name: pipelinesT(`page.defaultStages.${s.nameKey}`),
        color: s.color,
        position: s.position,
      }))
      const { error: stagesErr } = await db.from('pipeline_stages').insert(stagesPayload)
      if (stagesErr) {
        console.error('[leads-web capture] default stage seeding failed:', stagesErr)
        return
      }
    }
  }

  const { data: stages } = await db
    .from('pipeline_stages')
    .select('id, position')
    .eq('pipeline_id', pipeline.id)
    .order('position', { ascending: true })
    .limit(1)

  const firstStage = stages?.[0] as { id: string } | undefined
  if (!firstStage) return

  const { data: existingDeal } = await db
    .from('deals')
    .select('id')
    .eq('contact_id', contactId)
    .eq('pipeline_id', pipeline.id)
    .limit(1)
    .maybeSingle()
  if (existingDeal) return

  await db.from('deals').insert({
    account_id: accountId,
    user_id: ownerUserId,
    pipeline_id: pipeline.id,
    stage_id: firstStage.id,
    contact_id: contactId,
    title: dealTitle,
  })
}
