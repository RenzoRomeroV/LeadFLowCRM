const APPROVER_ROLES = new Set(['agent', 'admin', 'owner'])

/** Solo agent, admin u owner pueden aprobar pagos (los demás no pueden decidir). */
export function canBeApprover(role: string | null | undefined): boolean {
  return !!role && APPROVER_ROLES.has(role)
}

const VARIABLE_RE = /\{\{\s*\d+\s*\}\}/

/**
 * La plantilla de resultado se envía solo con su nombre: no puede tener
 * variables en el cuerpo ni en el encabezado, ni un encabezado de medios.
 */
export function isSimpleResultTemplate(tpl: {
  body_text?: string | null
  header_type?: string | null
  header_content?: string | null
}): boolean {
  if (tpl.header_type === 'image' || tpl.header_type === 'video' || tpl.header_type === 'document') return false
  if (VARIABLE_RE.test(tpl.body_text ?? '')) return false
  if (VARIABLE_RE.test(tpl.header_content ?? '')) return false
  return true
}
