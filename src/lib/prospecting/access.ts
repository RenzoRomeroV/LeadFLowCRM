/**
 * Captador de Clientes is Solmit's own tool: only the account marked with
 * `leads_web_user_id` (the same mark that enables Leads Web and Tracking
 * Solmit) may use it — every member of that account, by role. Other CRM
 * customers never spend Solmit's Google key.
 */
import { ForbiddenError, requireRole, type AccountContext } from '@/lib/auth/account'

export { DEFAULT_MONTHLY_PAGE_CAP, monthlyPageCap, monthlyPagesUsed } from './usage'

type AccountRole = Parameters<typeof requireRole>[0]

export async function requireProspecting(min: AccountRole): Promise<AccountContext> {
  const ctx = await requireRole(min)
  if (!ctx.account.leadsWebUserId) throw new ForbiddenError()
  return ctx
}
