import type { SupabaseClient } from '@supabase/supabase-js'
import { isSimpleResultTemplate } from './settings-eligibility'

export interface SettingsRefs {
  confirm_stage_id: string | null
  confirm_tag_id: string | null
  result_template_name: string | null
  followup_template_name?: string | null
  approver_template_name?: string | null
}

const TEMPLATE_KEYS = ['result_template_name', 'followup_template_name', 'approver_template_name'] as const

/**
 * Devuelve las referencias (stage / tag / template) que NO pertenecen a la
 * cuenta (o, en plantillas, no están aprobadas). Vacío = todo en orden.
 */
export async function findForeignRefs(
  db: SupabaseClient,
  accountId: string,
  refs: SettingsRefs,
): Promise<(keyof SettingsRefs)[]> {
  const bad: (keyof SettingsRefs)[] = []

  if (refs.confirm_stage_id) {
    const { data: stage } = await db
      .from('pipeline_stages')
      .select('id, pipeline_id')
      .eq('id', refs.confirm_stage_id)
      .maybeSingle()
    let ok = false
    if (stage) {
      const { data: pipeline } = await db
        .from('pipelines')
        .select('id')
        .eq('id', (stage as { pipeline_id: string }).pipeline_id)
        .eq('account_id', accountId)
        .maybeSingle()
      ok = !!pipeline
    }
    if (!ok) bad.push('confirm_stage_id')
  }

  if (refs.confirm_tag_id) {
    const { data: tag } = await db
      .from('tags')
      .select('id')
      .eq('id', refs.confirm_tag_id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!tag) bad.push('confirm_tag_id')
  }

  // Plantillas: aprobadas, de la cuenta y sin variables ni encabezado de medios
  // (se envían solo con su nombre).
  for (const key of TEMPLATE_KEYS) {
    const name = refs[key]
    if (!name) continue
    const { data: tpl } = await db
      .from('message_templates')
      .select('id, body_text, header_type, header_content')
      .eq('name', name)
      .eq('account_id', accountId)
      .eq('status', 'APPROVED')
      .limit(1)
      .maybeSingle()
    if (!tpl || !isSimpleResultTemplate(tpl as Parameters<typeof isSimpleResultTemplate>[0])) bad.push(key)
  }

  return bad
}

/** No se puede activar el cobro sin al menos un método activo con celular de 9 dígitos. */
export function canEnablePayments(methods: { active: boolean; phone: string }[]): boolean {
  return methods.some((m) => m.active && /^\d{9}$/.test(m.phone))
}

/**
 * Referencias que hay que verificar al guardar: solo las nuevas o cambiadas
 * respecto a lo guardado, y ninguna si el cobro queda apagado (así una
 * plantilla pausada por Meta nunca impide guardar ni apagar).
 */
export function refsToVerify(
  stored: Partial<SettingsRefs> | null,
  incoming: SettingsRefs,
  enabled: boolean,
): SettingsRefs {
  const pick = (key: keyof SettingsRefs): string | null => {
    if (!enabled) return null
    const next = incoming[key]
    if (!next) return null
    return (stored?.[key] ?? null) === next ? null : next
  }
  const out: SettingsRefs = {
    confirm_stage_id: pick('confirm_stage_id'),
    confirm_tag_id: pick('confirm_tag_id'),
    result_template_name: pick('result_template_name'),
  }
  if ('followup_template_name' in incoming) out.followup_template_name = pick('followup_template_name')
  if ('approver_template_name' in incoming) out.approver_template_name = pick('approver_template_name')
  return out
}
