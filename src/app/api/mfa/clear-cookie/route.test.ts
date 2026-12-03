import { describe, expect, it } from 'vitest'
import { POST } from './route'

describe('POST /api/mfa/clear-cookie', () => {
  it('expires the mfa cookie', async () => {
    const res = await POST()
    expect(res.status).toBe(200)
    const setCookie = res.headers.get('set-cookie')
    expect(setCookie).toContain('wacrm_mfa_ok=')
    expect(setCookie).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/)
  })
})
