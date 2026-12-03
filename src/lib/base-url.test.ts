import { afterEach, describe, expect, it } from 'vitest'
import { getBaseUrl } from './base-url'

const ORIGINAL_ENV = { ...process.env }

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('getBaseUrl', () => {
  it('returns NEXT_PUBLIC_SITE_URL with trailing slashes stripped, when set', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://crm-new-lemon.vercel.app///'
    const req = new Request('https://ignored.test/x')
    expect(getBaseUrl(req)).toBe('https://crm-new-lemon.vercel.app')
  })

  it('falls back to the x-forwarded-host/proto headers when no env var is set', () => {
    delete process.env.NEXT_PUBLIC_SITE_URL
    const req = new Request('https://ignored.test/x', {
      headers: { 'x-forwarded-host': 'app.example.com', 'x-forwarded-proto': 'https' },
    })
    expect(getBaseUrl(req)).toBe('https://app.example.com')
  })

  it('falls back to the Host header and the request protocol when there is no forwarded host', () => {
    delete process.env.NEXT_PUBLIC_SITE_URL
    const req = new Request('https://ignored.test/x', { headers: { host: 'bare.example.com' } })
    expect(getBaseUrl(req)).toBe('https://bare.example.com')
  })

  it('falls back to the marketing domain when nothing can be derived', () => {
    delete process.env.NEXT_PUBLIC_SITE_URL
    const req = new Request('https://ignored.test/x')
    expect(getBaseUrl(req)).toBe('https://wacrm.tech')
  })
})
