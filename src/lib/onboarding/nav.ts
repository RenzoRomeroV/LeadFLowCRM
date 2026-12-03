import type { OnboardingChecklist } from '@/lib/onboarding/checklist'
import { canEditSettings, type AccountRole } from '@/lib/auth/roles'

/** El ítem "Primeros pasos" del menú es solo para administradores. */
export function showOnboardingNav(role: AccountRole | null): boolean {
  return role != null && canEditSettings(role)
}

/**
 * Qué muestra el Panel sobre "Primeros pasos".
 * - welcome: vista de bienvenida existente (needsSetup), para todos.
 * - banner: tarjeta compacta sobre los KPIs, solo admin con pasos pendientes.
 */
export function dashboardSetupMode(args: {
  needsSetup: boolean
  isAdmin: boolean
  pendingCount: number | null
}): 'welcome' | 'banner' | 'none' {
  if (args.needsSetup) return 'welcome'
  if (args.isAdmin && args.pendingCount != null && args.pendingCount > 0) return 'banner'
  return 'none'
}

/**
 * Qué muestra la columna de pasos en la vista de bienvenida del admin.
 * 'none' cuando todo está listo: la tarjeta deja de mostrarse.
 */
export function welcomeStepsCard(args: {
  checklist: OnboardingChecklist | null
  loading: boolean
  error: boolean
}): 'card' | 'fallback' | 'loading' | 'none' {
  if (args.checklist) return args.checklist.allDone ? 'none' : 'card'
  if (args.error) return 'fallback'
  return args.loading ? 'loading' : 'fallback'
}
