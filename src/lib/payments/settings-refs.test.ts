import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { canEnablePayments, findForeignRefs, refsToVerify } from './settings-refs'

type Rows = Record<string, Record<string, unknown>[]>

function makeDb(rows: Rows): SupabaseClient {
  const from = (table: string) => {
    let data = [...(rows[table] ?? [])]
    const q: Record<string, unknown> = {}
    q.select = () => q
    q.eq = (c: string, v: unknown) => {
      data = data.filter((r) => r[c] === v)
      return q
    }
    q.limit = () => q
    q.maybeSingle = async () => ({ data: data[0] ?? null, error: null })
    return q
  }
  return { from } as unknown as SupabaseClient
}

const db = makeDb({
  pipelines: [
    { id: 'p-mine', account_id: 'A' },
    { id: 'p-other', account_id: 'B' },
  ],
  pipeline_stages: [
    { id: 's-mine', pipeline_id: 'p-mine' },
    { id: 's-other', pipeline_id: 'p-other' },
  ],
  tags: [
    { id: 't-mine', account_id: 'A' },
    { id: 't-other', account_id: 'B' },
  ],
  message_templates: [
    { id: 'm1', name: 'ok', account_id: 'A', status: 'APPROVED' },
    { id: 'm2', name: 'draft', account_id: 'A', status: 'DRAFT' },
    { id: 'm3', name: 'foreign', account_id: 'B', status: 'APPROVED' },
  ],
})

describe('findForeignRefs', () => {
  it('accepts own stage, tag and approved template, and null refs', async () => {
    expect(
      await findForeignRefs(db, 'A', { confirm_stage_id: 's-mine', confirm_tag_id: 't-mine', result_template_name: 'ok' }),
    ).toEqual([])
    expect(
      await findForeignRefs(db, 'A', { confirm_stage_id: null, confirm_tag_id: null, result_template_name: null }),
    ).toEqual([])
  })

  it('flags refs from another account, unknown ids and unapproved templates', async () => {
    expect(
      await findForeignRefs(db, 'A', { confirm_stage_id: 's-other', confirm_tag_id: 't-other', result_template_name: 'foreign' }),
    ).toEqual(['confirm_stage_id', 'confirm_tag_id', 'result_template_name'])
    expect(
      await findForeignRefs(db, 'A', { confirm_stage_id: 'nope', confirm_tag_id: null, result_template_name: 'draft' }),
    ).toEqual(['confirm_stage_id', 'result_template_name'])
  })
})

describe('canEnablePayments', () => {
  it('requires an active method with a valid phone', () => {
    expect(canEnablePayments([])).toBe(false)
    expect(canEnablePayments([{ active: false, phone: '987654321' }])).toBe(false)
    expect(canEnablePayments([{ active: true, phone: '123' }])).toBe(false)
    expect(canEnablePayments([{ active: true, phone: '987654321' }])).toBe(true)
  })
})

describe('refsToVerify', () => {
  const incoming = { confirm_stage_id: 's1', confirm_tag_id: 't1', result_template_name: 'tpl' }

  it('verifies everything on first save and only changed refs afterwards', () => {
    expect(refsToVerify(null, incoming, true)).toEqual(incoming)
    expect(refsToVerify({ ...incoming, confirm_tag_id: 'old' }, incoming, true)).toEqual({
      confirm_stage_id: null,
      confirm_tag_id: 't1',
      result_template_name: null,
    })
    expect(refsToVerify(incoming, incoming, true)).toEqual({
      confirm_stage_id: null,
      confirm_tag_id: null,
      result_template_name: null,
    })
  })

  it('verifies nothing when payments are disabled', () => {
    expect(refsToVerify(null, incoming, false)).toEqual({
      confirm_stage_id: null,
      confirm_tag_id: null,
      result_template_name: null,
    })
  })
})

describe('refsToVerify — plantillas nuevas', () => {
  it('verifies only changed/new followup and approver templates', () => {
    const incoming = {
      confirm_stage_id: null,
      confirm_tag_id: null,
      result_template_name: null,
      followup_template_name: 'seg',
      approver_template_name: 'aviso',
    }
    expect(refsToVerify({ followup_template_name: 'seg' }, incoming, true)).toMatchObject({
      followup_template_name: null,
      approver_template_name: 'aviso',
    })
    expect(refsToVerify(null, incoming, false)).toMatchObject({
      followup_template_name: null,
      approver_template_name: null,
    })
  })
})

describe('findForeignRefs — plantillas con variables', () => {
  it('flags approved templates that have variables or media headers', async () => {
    const db2 = makeDb({
      message_templates: [
        { id: 'a', name: 'simple', account_id: 'A', status: 'APPROVED', body_text: 'Hola', header_type: null, header_content: null },
        { id: 'b', name: 'vars', account_id: 'A', status: 'APPROVED', body_text: 'Hola {{1}}', header_type: null, header_content: null },
        { id: 'c', name: 'media', account_id: 'A', status: 'APPROVED', body_text: 'Hola', header_type: 'image', header_content: null },
      ],
    })
    const base = { confirm_stage_id: null, confirm_tag_id: null, result_template_name: null }
    expect(await findForeignRefs(db2, 'A', { ...base, followup_template_name: 'simple', approver_template_name: 'simple' })).toEqual([])
    expect(await findForeignRefs(db2, 'A', { ...base, followup_template_name: 'vars', approver_template_name: 'media' })).toEqual([
      'followup_template_name',
      'approver_template_name',
    ])
  })
})
