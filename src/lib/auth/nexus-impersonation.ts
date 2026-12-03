/**
 * "Entrar como" from Nexus (BackOffice). Nexus asks the LeadFlow backend
 * (M2M admin key) for a one-time impersonation token — 5-minute TTL, single
 * use, audited there — and opens <crm>/impersonate#token=…. Only LeadFlow
 * can validate that token, so we redeem it there, read who it was issued
 * for, and close the LeadFlow session it opened. User ids were kept in the
 * 2026-11-30 migration, so the id identifies the CRM user too.
 *
 * Server only.
 */

export type NexusRedeemResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: 'invalid_token' | 'not_configured' | 'unavailable' }

const TOKEN_RE = /^[A-Za-z0-9_-]{16,512}$/

export async function redeemNexusToken(
  token: string,
  opts: { legacyBase: string; fetchImpl?: typeof fetch },
): Promise<NexusRedeemResult> {
  if (!opts.legacyBase) return { ok: false, reason: 'not_configured' }
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return { ok: false, reason: 'invalid_token' }
  const doFetch = opts.fetchImpl ?? fetch
  const api = `${opts.legacyBase.replace(/\/+$/, '')}/api/v1/comercial/auth`
  const timeout = () => AbortSignal.timeout(8000)
  try {
    const res = await doFetch(`${api}/impersonate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: timeout(),
    })
    if (!res.ok) return { ok: false, reason: res.status >= 500 ? 'unavailable' : 'invalid_token' }
    const pair = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string } | null
    if (!pair?.access_token) return { ok: false, reason: 'invalid_token' }

    const meRes = await doFetch(`${api}/me`, {
      headers: { Authorization: `Bearer ${pair.access_token}` },
      signal: timeout(),
    })
    const me = (await meRes.json().catch(() => null)) as { id?: string; email?: string; status?: string } | null

    // Close the LeadFlow session the redeem opened; best effort.
    if (pair.refresh_token) {
      await doFetch(`${api}/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: pair.refresh_token }),
        signal: timeout(),
      }).catch(() => undefined)
    }

    if (!meRes.ok || !me?.id || !me.email || me.status !== 'active') return { ok: false, reason: 'invalid_token' }
    return { ok: true, userId: me.id, email: me.email.trim().toLowerCase() }
  } catch {
    return { ok: false, reason: 'unavailable' }
  }
}
