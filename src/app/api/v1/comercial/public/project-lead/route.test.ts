import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ post: vi.fn(), options: vi.fn() }))
vi.mock('@/app/api/public/leads-web/capture/route', () => ({ POST: h.post, OPTIONS: h.options }))

import { POST, OPTIONS } from './route'

describe('legacy /api/v1/comercial/public/project-lead', () => {
  it('delegates POST and OPTIONS to the Leads Web capture handler', async () => {
    const res = new Response('{}')
    h.post.mockResolvedValue(res)
    h.options.mockResolvedValue(res)
    const req = new Request('https://x.test/api/v1/comercial/public/project-lead', { method: 'POST' })
    expect(await POST(req)).toBe(res)
    expect(h.post).toHaveBeenCalledWith(req)
    expect(await OPTIONS(req)).toBe(res)
    expect(h.options).toHaveBeenCalledWith(req)
  })
})
