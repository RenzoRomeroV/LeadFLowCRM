/**
 * Preferencia "menú lateral colapsado" (solo escritorio), guardada por
 * navegador en localStorage. Es una comodidad por usuario: si el storage está
 * bloqueado (modo privado, permisos), se cae a "expandido" sin romper nada.
 */
export const SIDEBAR_COLLAPSED_KEY = 'crm:sidebar-collapsed'

type ReadableStorage = { getItem: (key: string) => string | null }
type WritableStorage = { setItem: (key: string, value: string) => void }

export function readSidebarCollapsed(storage: ReadableStorage | null | undefined): boolean {
  try {
    return storage?.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

export function writeSidebarCollapsed(
  storage: WritableStorage | null | undefined,
  collapsed: boolean,
): void {
  try {
    storage?.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0')
  } catch {
    // Storage bloqueado: la preferencia simplemente no se recuerda.
  }
}
