import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: h.requirePlatformAdmin,
}))

import { GET } from './route'

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
})

describe('GET /api/superadmin/me', () => {
  it('returns isPlatformAdmin: true for a platform admin', async () => {
    h.requirePlatformAdmin.mockResolvedValue({ userId: 'user-1' })
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ isPlatformAdmin: true })
  })

  it('returns isPlatformAdmin: false (never a 403) for a non-admin', async () => {
    h.requirePlatformAdmin.mockRejectedValue(new Error('forbidden'))
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ isPlatformAdmin: false })
  })
})
