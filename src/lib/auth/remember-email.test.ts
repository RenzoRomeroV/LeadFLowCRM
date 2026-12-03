import { describe, expect, it } from 'vitest'
import {
  REMEMBER_EMAIL_KEY,
  loginPrefill,
  readRememberedEmail,
  showCreateAccountLink,
  writeRememberedEmail,
} from './remember-email'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  }
}

describe('remembered login email', () => {
  it('reads empty when nothing was remembered', () => {
    expect(readRememberedEmail(memoryStorage())).toBe('')
  })

  it('round-trips an email and forgets it when given null', () => {
    const s = memoryStorage()
    writeRememberedEmail(s, 'ana@empresa.com')
    expect(s.data.get(REMEMBER_EMAIL_KEY)).toBe('ana@empresa.com')
    expect(readRememberedEmail(s)).toBe('ana@empresa.com')
    writeRememberedEmail(s, null)
    expect(s.data.has(REMEMBER_EMAIL_KEY)).toBe(false)
    expect(readRememberedEmail(s)).toBe('')
  })

  it('never throws when storage is blocked or missing', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readRememberedEmail(blocked)).toBe('')
    expect(() => writeRememberedEmail(blocked, 'a@b.c')).not.toThrow()
    expect(() => writeRememberedEmail(blocked, null)).not.toThrow()
    expect(readRememberedEmail(null)).toBe('')
  })
})

describe('loginPrefill', () => {
  it('before the user touches anything, mirrors what was remembered', () => {
    expect(loginPrefill({ remembered: 'ana@empresa.com', emailInput: null, rememberInput: null })).toEqual({
      email: 'ana@empresa.com',
      remember: true,
    })
    expect(loginPrefill({ remembered: '', emailInput: null, rememberInput: null })).toEqual({
      email: '',
      remember: false,
    })
  })

  it("the user's own edits always win over the remembered value", () => {
    expect(loginPrefill({ remembered: 'ana@empresa.com', emailInput: 'otro@x.com', rememberInput: false })).toEqual({
      email: 'otro@x.com',
      remember: false,
    })
    expect(loginPrefill({ remembered: '', emailInput: '', rememberInput: true })).toEqual({
      email: '',
      remember: true,
    })
  })
})

describe('showCreateAccountLink', () => {
  it('hides "Crear cuenta" without an invitation (accounts are created by SuperAdmin)', () => {
    expect(showCreateAccountLink(null)).toBe(false)
    expect(showCreateAccountLink('')).toBe(false)
  })

  it('shows it for an invited teammate who still needs to set a password', () => {
    expect(showCreateAccountLink('abc123')).toBe(true)
  })
})
