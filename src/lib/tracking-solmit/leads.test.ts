import { describe, expect, it } from 'vitest'

import { SOLMIT_LEADS_OR_FILTER, buildCrmSection, isSolmitSiteLead } from './leads'

describe('isSolmitSiteLead', () => {
  it.each([
    [{ source_page: 'Solmit', project: 'Koda' }, true],
    [{ source_page: 'Solmit', project: null }, true],
    [{ source_page: null, project: 'Solmit' }, true],
    [{ source_page: 'Koda', project: 'Solmit' }, false],
    [{ source_page: null, project: 'Koda' }, false],
    [{ source_page: 'Nexa', project: 'Nexa' }, false],
    [{ source_page: null, project: null }, false],
  ])('%o → %s', (lead, expected) => {
    expect(isSolmitSiteLead(lead)).toBe(expected)
  })

  it('has a PostgREST or-filter equivalent to the predicate', () => {
    expect(SOLMIT_LEADS_OR_FILTER).toBe('source_page.eq.Solmit,and(source_page.is.null,project.eq.Solmit)')
  })
})

const lead = (id: string, contactId: string | null, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Lead ${id}`,
  created_at: `2026-11-2${id}T15:00:00Z`,
  ai_problem: null,
  wants_meeting: false,
  contact_id: contactId,
  project: 'Solmit',
  source_page: 'Solmit',
  ...extra,
})

describe('buildCrmSection', () => {
  it('lists Solmit-site leads newest first with their pipeline state, and counts the funnel tail', () => {
    const section = buildCrmSection({
      leads: [
        lead('1', 'c1', { ai_problem: 'Quiere automatizar', wants_meeting: true }),
        lead('2', 'c2'),
        lead('3', null),
        lead('4', 'c4', { source_page: 'Koda', project: 'Koda' }),
      ],
      previousLeads: [{ source_page: 'Solmit', project: 'Solmit' }, { source_page: 'Koda', project: 'Koda' }],
      deals: [
        { id: 'd1', contact_id: 'c1', status: 'won', stage_id: 's2', pipeline_id: 'p1', updated_at: '2026-11-25T00:00:00Z' },
        { id: 'd1b', contact_id: 'c1', status: 'open', stage_id: 's1', pipeline_id: 'p1', updated_at: '2026-11-28T00:00:00Z' },
        { id: 'd2', contact_id: 'c2', status: 'open', stage_id: 's1', pipeline_id: 'p1', updated_at: '2026-11-26T00:00:00Z' },
      ],
      stages: [
        { id: 's1', name: 'Nuevo', color: '#3b82f6' },
        { id: 's2', name: 'Cerrado', color: '#22c55e' },
      ],
      pipelines: [{ id: 'p1', name: 'Solmit' }],
    })

    expect(section.count).toBe(3)
    expect(section.previousCount).toBe(1)
    expect(section.withDeal).toBe(2)
    expect(section.won).toBe(1)
    expect(section.leads.map((l) => l.id)).toEqual(['3', '2', '1'])
    expect(section.leads[2]).toEqual({
      id: '1',
      name: 'Lead 1',
      createdAt: '2026-11-21T15:00:00Z',
      aiProblem: 'Quiere automatizar',
      wantsMeeting: true,
      contactId: 'c1',
      deal: { status: 'won', stageName: 'Cerrado', stageColor: '#22c55e', pipelineName: 'Solmit' },
    })
    expect(section.leads[1].deal).toEqual({
      status: 'open',
      stageName: 'Nuevo',
      stageColor: '#3b82f6',
      pipelineName: 'Solmit',
    })
    expect(section.leads[0].deal).toBeNull()
  })

  it('handles no leads at all', () => {
    expect(buildCrmSection({ leads: [], previousLeads: [], deals: [], stages: [], pipelines: [] })).toEqual({
      leads: [],
      count: 0,
      previousCount: 0,
      withDeal: 0,
      won: 0,
    })
  })
})
