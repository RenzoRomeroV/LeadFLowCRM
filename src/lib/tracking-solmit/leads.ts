import type { BotLead, BotLeadDeal, CrmSection } from './types'

/**
 * A lead captured by the chat bot on solmitsac.net. Newer captures carry
 * `source_page = 'Solmit'`; older ones only have the project. A lead from
 * another landing (Koda, Nexa…) never counts, even if its project is Solmit.
 */
export function isSolmitSiteLead(lead: { source_page: string | null; project: string | null }): boolean {
  return lead.source_page === 'Solmit' || (lead.source_page == null && lead.project === 'Solmit')
}

/** PostgREST `.or()` equivalent of `isSolmitSiteLead`. */
export const SOLMIT_LEADS_OR_FILTER = 'source_page.eq.Solmit,and(source_page.is.null,project.eq.Solmit)'

export const LEAD_COLUMNS = 'id, name, created_at, ai_problem, wants_meeting, contact_id, project, source_page'

export interface LeadRow {
  id: string
  name: string
  created_at: string
  ai_problem: string | null
  wants_meeting: boolean | null
  contact_id: string | null
  project: string | null
  source_page: string | null
}

export interface DealRow {
  id: string
  contact_id: string | null
  status: string | null
  stage_id: string | null
  pipeline_id: string | null
  updated_at: string | null
  created_at?: string | null
}

export interface StageRow {
  id: string
  name: string
  color: string | null
}

export interface PipelineRow {
  id: string
  name: string
}

/** A won deal wins; otherwise the most recently touched one. */
function pickDeal(deals: DealRow[]): DealRow | null {
  if (deals.length === 0) return null
  const won = deals.filter((d) => d.status === 'won')
  const pool = won.length > 0 ? won : deals
  return [...pool].sort((a, b) =>
    String(b.updated_at ?? b.created_at ?? '').localeCompare(String(a.updated_at ?? a.created_at ?? '')),
  )[0]
}

export function buildCrmSection({
  leads,
  previousLeads,
  deals,
  stages,
  pipelines,
}: {
  leads: LeadRow[]
  previousLeads: { source_page: string | null; project: string | null }[]
  deals: DealRow[]
  stages: StageRow[]
  pipelines: PipelineRow[]
}): CrmSection {
  const solmit = leads.filter(isSolmitSiteLead)
  const stageById = new Map(stages.map((s) => [s.id, s]))
  const pipelineById = new Map(pipelines.map((p) => [p.id, p]))
  const dealsByContact = new Map<string, DealRow[]>()
  for (const d of deals) {
    if (!d.contact_id) continue
    const list = dealsByContact.get(d.contact_id) ?? []
    list.push(d)
    dealsByContact.set(d.contact_id, list)
  }

  let withDeal = 0
  let won = 0
  const out: BotLead[] = solmit.map((l) => {
    const contactDeals = l.contact_id ? (dealsByContact.get(l.contact_id) ?? []) : []
    if (contactDeals.length > 0) withDeal++
    if (contactDeals.some((d) => d.status === 'won')) won++
    const picked = pickDeal(contactDeals)
    let deal: BotLeadDeal | null = null
    if (picked) {
      const stage = picked.stage_id ? stageById.get(picked.stage_id) : undefined
      const pipeline = picked.pipeline_id ? pipelineById.get(picked.pipeline_id) : undefined
      deal = {
        status: picked.status ?? 'open',
        stageName: stage?.name ?? null,
        stageColor: stage?.color ?? null,
        pipelineName: pipeline?.name ?? null,
      }
    }
    return {
      id: l.id,
      name: l.name,
      createdAt: l.created_at,
      aiProblem: l.ai_problem,
      wantsMeeting: !!l.wants_meeting,
      contactId: l.contact_id,
      deal,
    }
  })
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return {
    leads: out,
    count: out.length,
    previousCount: previousLeads.filter(isSolmitSiteLead).length,
    withDeal,
    won,
  }
}
