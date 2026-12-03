import { describe, expect, it } from 'vitest'
import { DEFAULT_PIPELINE_STAGES } from './default-stages'

describe('DEFAULT_PIPELINE_STAGES', () => {
  it('has exactly the 5 stages in the spec-defined order, position 0..4', () => {
    expect(DEFAULT_PIPELINE_STAGES.map((s) => s.nameKey)).toEqual([
      'newLead',
      'qualified',
      'proposalSent',
      'negotiation',
      'won',
    ])
    expect(DEFAULT_PIPELINE_STAGES.map((s) => s.position)).toEqual([0, 1, 2, 3, 4])
  })
})
