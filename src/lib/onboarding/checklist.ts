export type OnboardingStepId =
  | 'whatsapp' | 'payment' | 'template' | 'google_calendar'
  | 'facebook' | 'instagram' | 'ai_agent' | 'first_post' | 'team'
export type OnboardingGroup = 'essential' | 'recommended' | 'optional'
export type OnboardingAction = 'dismiss' | 'restore' | 'confirm' | 'unconfirm'

/** Hechos detectados en datos reales. */
export interface OnboardingState {
  whatsappConnected: boolean
  templateDelivered: boolean
  hasApprovedTemplate: boolean
  googleCalendarActive: boolean
  facebookConnected: boolean
  instagramConnected: boolean
  aiAutoReplyOn: boolean
  hasSocialPost: boolean
  memberCount: number
}

export interface OnboardingPrefs {
  dismissed: string[]
  confirmed: string[]
}

export interface OnboardingStep {
  id: OnboardingStepId
  group: OnboardingGroup
  href: string
  external: boolean
  done: boolean
  dismissed: boolean
  canDismiss: boolean
  canConfirm: boolean
  /**
   * The admin marked it done by hand ("Ya lo hice"). Distinct from `done`,
   * which payment can also reach through a delivered template; only a
   * manual confirmation can be undone.
   */
  confirmed: boolean
}

export interface OnboardingChecklist {
  steps: OnboardingStep[]
  /** essential + recommended, no done, no dismissed */
  pendingCount: number
  /** sobre essential + recommended no descartados */
  doneCount: number
  totalCount: number
  allDone: boolean
}

export const WHATSAPP_MANAGER_URL = 'https://business.facebook.com/wa/manage/home/'

interface StepDef {
  id: OnboardingStepId
  group: OnboardingGroup
  href: string
  external?: boolean
  canDismiss: boolean
  canConfirm?: boolean
}

const STEP_DEFS: readonly StepDef[] = [
  { id: 'whatsapp', group: 'essential', href: '/settings?tab=whatsapp', canDismiss: false },
  { id: 'payment', group: 'essential', href: WHATSAPP_MANAGER_URL, external: true, canDismiss: false, canConfirm: true },
  { id: 'template', group: 'essential', href: '/settings?tab=templates', canDismiss: false },
  { id: 'google_calendar', group: 'recommended', href: '/settings?tab=google', canDismiss: true },
  { id: 'facebook', group: 'recommended', href: '/settings?tab=social', canDismiss: true },
  { id: 'instagram', group: 'recommended', href: '/settings?tab=social', canDismiss: true },
  { id: 'ai_agent', group: 'recommended', href: '/agents', canDismiss: true },
  { id: 'first_post', group: 'optional', href: '/publicidad', canDismiss: true },
  { id: 'team', group: 'optional', href: '/settings?tab=members', canDismiss: true },
]

export const ONBOARDING_STEP_IDS: readonly OnboardingStepId[] = STEP_DEFS.map((d) => d.id)

function isDone(id: OnboardingStepId, s: OnboardingState, prefs: OnboardingPrefs): boolean {
  switch (id) {
    case 'whatsapp': return s.whatsappConnected
    case 'payment': return prefs.confirmed.includes('payment') || s.templateDelivered
    case 'template': return s.hasApprovedTemplate
    case 'google_calendar': return s.googleCalendarActive
    case 'facebook': return s.facebookConnected
    case 'instagram': return s.instagramConnected
    case 'ai_agent': return s.aiAutoReplyOn
    case 'first_post': return s.hasSocialPost
    case 'team': return s.memberCount > 1
  }
}

export function buildChecklist(state: OnboardingState, prefs: OnboardingPrefs): OnboardingChecklist {
  const steps: OnboardingStep[] = STEP_DEFS.map((d) => {
    const done = isDone(d.id, state, prefs)
    return {
      id: d.id,
      group: d.group,
      href: d.href,
      external: d.external ?? false,
      done,
      // Done wins: a step dismissed and later connected shows as done.
      dismissed: d.canDismiss && !done && prefs.dismissed.includes(d.id),
      canDismiss: d.canDismiss,
      canConfirm: d.canConfirm ?? false,
      confirmed: d.canConfirm === true && prefs.confirmed.includes(d.id),
    }
  })

  const counted = steps.filter((s) => s.group !== 'optional' && !s.dismissed)
  const doneCount = counted.filter((s) => s.done).length
  const pendingCount = counted.length - doneCount

  return { steps, pendingCount, doneCount, totalCount: counted.length, allDone: pendingCount === 0 }
}

export function isAllowedAction(stepId: string, action: string): stepId is OnboardingStepId {
  const def = STEP_DEFS.find((d) => d.id === stepId)
  if (!def) return false
  if (action === 'dismiss' || action === 'restore') return def.canDismiss
  if (action === 'confirm' || action === 'unconfirm') return def.canConfirm === true
  return false
}
