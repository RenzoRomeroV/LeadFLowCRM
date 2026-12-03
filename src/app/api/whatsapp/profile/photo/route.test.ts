import { beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'

function makeSupabaseMock() {
  function builder(table: string) {
    const result = () => {
      if (table === 'profiles') {
        return { data: { account_id: 'acct-1', account_role: callerRole }, error: null }
      }
      if (table === 'accounts') return { data: { id: 'acct-1', name: 'Acme' }, error: null }
      if (table === 'whatsapp_config') {
        return { data: { phone_number_id: '111', access_token: 'enc' }, error: null }
      }
      return { data: null, error: null }
    }
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq']) b[m] = vi.fn(() => b)
    b.single = vi.fn(async () => result())
    b.maybeSingle = vi.fn(async () => result())
    return b
  }
  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })),
    },
    from: vi.fn((table: string) => builder(table)),
  }
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => makeSupabaseMock()),
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: vi.fn(() => 'plaintext-token') }))

const meta = vi.hoisted(() => ({
  uploadResumableMedia: vi.fn(async () => ({ handle: 'h:123' })),
  updateBusinessProfile: vi.fn(async () => undefined),
  getBusinessProfile: vi.fn(async () => ({ profile_picture_url: 'https://x/p.jpg' })),
}))
vi.mock('@/lib/whatsapp/meta-api', () => meta)

import { POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

function upload(bytes: Uint8Array, name = 'a.png', type = 'image/png') {
  const fd = new FormData()
  fd.set('file', new File([bytes as BlobPart], name, { type }))
  return POST(new Request('http://localhost/api/whatsapp/profile/photo', { method: 'POST', body: fd }))
}

beforeEach(() => {
  callerRole = 'admin'
  vi.stubEnv('META_APP_ID', 'app-1')
  Object.values(meta).forEach((m) => m.mockClear())
  __resetRateLimitForTests()
})

describe('POST /api/whatsapp/profile/photo', () => {
  it('rejects non-admins', async () => {
    callerRole = 'agent'
    expect((await upload(PNG)).status).toBe(403)
    expect(meta.uploadResumableMedia).not.toHaveBeenCalled()
  })

  it('rejects files that are not JPG/PNG even if the mime claims so', async () => {
    const res = await upload(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('photo_type')
  })

  it('rejects files over 5 MB', async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1)
    big.set(PNG)
    const res = await upload(big)
    expect(res.status).toBe(413)
    expect(meta.uploadResumableMedia).not.toHaveBeenCalled()
  })

  it('uploads, sets the handle and returns the refreshed profile', async () => {
    const res = await upload(PNG)
    expect(res.status).toBe(200)
    expect(meta.uploadResumableMedia).toHaveBeenCalledWith(
      expect.objectContaining({ appId: 'app-1', mimeType: 'image/png' }),
    )
    expect(meta.updateBusinessProfile).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { profile_picture_handle: 'h:123' } }),
    )
    expect((await res.json()).profile.profile_picture_url).toBe('https://x/p.jpg')
  })
})
