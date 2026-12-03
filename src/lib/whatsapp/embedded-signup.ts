/**
 * Embedded Signup helpers: code exchange, WABA discovery, choice helpers.
 *
 * The code exchange NEVER sends `redirect_uri` (not even empty): Meta
 * answers error 191 for the JS-SDK popup flow. The real WABA and phone
 * number are always decided server-side; whatever the browser sends is
 * only a hint accepted when it matches what was discovered.
 */

import { randomBytes, randomInt } from 'node:crypto'
import { META_API_BASE, throwMetaError, type WabaPhoneNumber } from './meta-api'

export interface ExchangeEmbeddedSignupCodeArgs {
  appId: string
  appSecret: string
  code: string
}

export async function exchangeEmbeddedSignupCode({
  appId,
  appSecret,
  code,
}: ExchangeEmbeddedSignupCodeArgs): Promise<string> {
  const params = new URLSearchParams({ client_id: appId, client_secret: appSecret, code })
  const response = await fetch(`${META_API_BASE}/oauth/access_token?${params.toString()}`)
  if (!response.ok) await throwMetaError(response, 'Failed to exchange the Embedded Signup code')
  const data = (await response.json()) as { access_token?: string }
  if (!data.access_token) throw new Error('Meta did not return an access_token')
  return data.access_token
}

export interface DiscoverWabaIdsArgs {
  appId: string
  appSecret: string
  userToken: string
}

export async function discoverWabaIds({
  appId,
  appSecret,
  userToken,
}: DiscoverWabaIdsArgs): Promise<string[]> {
  const params = new URLSearchParams({
    input_token: userToken,
    access_token: `${appId}|${appSecret}`,
  })
  const response = await fetch(`${META_API_BASE}/debug_token?${params.toString()}`)
  if (!response.ok) await throwMetaError(response, 'Failed to read the authorized WhatsApp accounts')
  const body = (await response.json()) as {
    data?: { granular_scopes?: Array<{ scope?: string; target_ids?: Array<string | number> }> }
  }
  const ids = new Set<string>()
  for (const s of body.data?.granular_scopes ?? []) {
    if (s.scope !== 'whatsapp_business_management') continue
    for (const id of s.target_ids ?? []) ids.add(String(id))
  }
  return [...ids]
}

export type PickWabaResult =
  | { ok: true; wabaId: string }
  | { ok: false; reason: 'no_waba' | 'multiple_wabas' }

export function pickWabaId(
  discovered: string[],
  hint: string | null | undefined,
): PickWabaResult {
  if (discovered.length === 0) return { ok: false, reason: 'no_waba' }
  if (discovered.length === 1) return { ok: true, wabaId: discovered[0] }
  if (hint && discovered.includes(hint)) return { ok: true, wabaId: hint }
  return { ok: false, reason: 'multiple_wabas' }
}

export type PickPhoneNumberResult =
  | { ok: true; phoneNumberId: string }
  | { ok: false; reason: 'no_phone_number' | 'needs_choice' }

export function pickPhoneNumber(
  numbers: WabaPhoneNumber[],
  hint: string | null | undefined,
): PickPhoneNumberResult {
  if (numbers.length === 0) return { ok: false, reason: 'no_phone_number' }
  if (numbers.length === 1) return { ok: true, phoneNumberId: numbers[0].id }
  if (hint && numbers.some((n) => n.id === hint)) return { ok: true, phoneNumberId: hint }
  return { ok: false, reason: 'needs_choice' }
}

export function generateVerifyToken(): string {
  return randomBytes(32).toString('hex')
}

export function generateRegistrationPin(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

export interface FetchWabaOwnerBusinessIdArgs {
  wabaId: string
  accessToken: string
}

export async function fetchWabaOwnerBusinessId({
  wabaId,
  accessToken,
}: FetchWabaOwnerBusinessIdArgs): Promise<string | null> {
  const response = await fetch(`${META_API_BASE}/${wabaId}?fields=owner_business_info`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) await throwMetaError(response, 'Failed to read the WhatsApp Business Account owner')
  const data = (await response.json()) as { owner_business_info?: { id?: string | number } }
  const id = data.owner_business_info?.id
  return id === undefined || id === null ? null : String(id)
}
