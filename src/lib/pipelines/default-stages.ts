/**
 * Spec-defined seed stages for a brand-new pipeline — name and color
 * per the product spec. Names are message keys under
 * `Pipelines.page.defaultStages` so the seeded stages come out in the
 * UI language. Shared by the client-side "Create pipeline" flow
 * (src/app/(dashboard)/pipelines/page.tsx) and the server-side
 * auto-create in the Leads Web capture endpoint (RQ2026-1004) — both
 * must seed the exact same 5 stages, never a second diverging default.
 */
export const DEFAULT_PIPELINE_STAGES = [
  { nameKey: 'newLead', color: '#3b82f6', position: 0 }, // blue
  { nameKey: 'qualified', color: '#eab308', position: 1 }, // yellow
  { nameKey: 'proposalSent', color: '#f97316', position: 2 }, // orange
  { nameKey: 'negotiation', color: '#8b5cf6', position: 3 }, // purple
  { nameKey: 'won', color: '#22c55e', position: 4 }, // green
] as const
