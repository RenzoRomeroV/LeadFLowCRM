export interface PipelineAutomation {
  ai_auto_move: boolean;
  auto_create_from_whatsapp: boolean;
  appointment_stage_id: string | null;
}

/**
 * At most one pipeline per account can auto-create deals from WhatsApp
 * (unique partial index), so the others must be turned off BEFORE this one
 * is turned on.
 */
export function automationUpdates(
  pipelineId: string,
  next: PipelineAutomation,
  others: Array<{ id: string; auto_create_from_whatsapp: boolean }>,
): { turnOffAutoCreateIds: string[]; pipelineUpdate: PipelineAutomation } {
  const turnOffAutoCreateIds = next.auto_create_from_whatsapp
    ? others
        .filter((p) => p.id !== pipelineId && p.auto_create_from_whatsapp)
        .map((p) => p.id)
    : [];
  return { turnOffAutoCreateIds, pipelineUpdate: { ...next } };
}

/** Drop an appointment stage id that no longer exists (e.g. just deleted). */
export function validAppointmentStageId(
  id: string | null,
  stages: ReadonlyArray<{ id: string }>,
): string | null {
  return id && stages.some((s) => s.id === id) ? id : null;
}
