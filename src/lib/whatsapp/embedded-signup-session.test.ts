import { describe, it, expect } from 'vitest'
import { encrypt } from './encryption'
import {
  sealPendingSession,
  openPendingSession,
  PENDING_SESSION_COOKIE,
  PENDING_SESSION_MAX_AGE_S,
} from './embedded-signup-session'

const S = { accountId: 'acc-1', wabaId: 'waba-1', accessToken: 'EAAB-secret-token' }

describe('embedded-signup-session', () => {
  it('exporta constantes', () => {
    expect(PENDING_SESSION_COOKIE).toBe('wa_es_pending')
    expect(PENDING_SESSION_MAX_AGE_S).toBe(600)
  })
  it('ida y vuelta con la misma cuenta', () => {
    const sealed = sealPendingSession(S, 1000)
    expect(openPendingSession(sealed, 'acc-1', 2000)).toEqual({
      wabaId: 'waba-1',
      accessToken: 'EAAB-secret-token',
    })
  })
  it('otra cuenta -> null', () => {
    expect(openPendingSession(sealPendingSession(S, 1000), 'acc-2', 2000)).toBeNull()
  })
  it('expirada -> null', () => {
    const sealed = sealPendingSession(S, 1000)
    expect(openPendingSession(sealed, 'acc-1', 1000 + 600_000 + 1)).toBeNull()
  })
  it('basura o undefined -> null sin lanzar', () => {
    expect(openPendingSession('garbage', 'acc-1')).toBeNull()
    expect(openPendingSession(undefined, 'acc-1')).toBeNull()
    expect(openPendingSession('', 'acc-1')).toBeNull()
    expect(openPendingSession('a:b:c', 'acc-1')).toBeNull()
  })
  it('JSON mal formado o campos faltantes -> null', () => {
    expect(openPendingSession(encrypt('not json'), 'acc-1')).toBeNull()
    expect(openPendingSession(encrypt('null'), 'acc-1')).toBeNull()
    expect(
      openPendingSession(encrypt(JSON.stringify({ accountId: 'acc-1', exp: 9e15 })), 'acc-1', 1),
    ).toBeNull()
  })
  it('no contiene el token en claro', () => {
    expect(sealPendingSession(S)).not.toContain('EAAB-secret-token')
  })
})
