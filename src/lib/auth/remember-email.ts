/**
 * "Recordarme" on the login screen: remembers the last email in this
 * browser and pre-fills it next time — same behaviour as the original
 * LeadFlow login. Only the email is stored, never the password. Safe when
 * storage is blocked (private mode, permissions): it simply doesn't remember.
 */
export const REMEMBER_EMAIL_KEY = 'crm:login-email'

type Storage = {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

export function readRememberedEmail(storage: Pick<Storage, 'getItem'> | null | undefined): string {
  try {
    return storage?.getItem(REMEMBER_EMAIL_KEY) ?? ''
  } catch {
    return ''
  }
}

export function writeRememberedEmail(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined,
  email: string | null,
): void {
  try {
    if (email) storage?.setItem(REMEMBER_EMAIL_KEY, email)
    else storage?.removeItem(REMEMBER_EMAIL_KEY)
  } catch {
    // Storage blocked: the email just isn't remembered.
  }
}

/**
 * What the login form shows. The remembered email is only known in the
 * browser (the server render sees ''), so the form keeps the user's own
 * edits separately (`null` = untouched) and they always win.
 */
export function loginPrefill({
  remembered,
  emailInput,
  rememberInput,
}: {
  remembered: string
  emailInput: string | null
  rememberInput: boolean | null
}): { email: string; remember: boolean } {
  return {
    email: emailInput ?? remembered,
    remember: rememberInput ?? remembered !== '',
  }
}

/**
 * Accounts are created by the SuperAdmin, so the login never offers
 * "Crear cuenta" — except for an invited teammate (`?invite=`), who still
 * has to create a password through /signup?invite=….
 */
export function showCreateAccountLink(inviteToken: string | null): boolean {
  return Boolean(inviteToken)
}
