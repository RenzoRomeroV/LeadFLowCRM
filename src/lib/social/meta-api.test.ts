import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  buildAuthorizationUrl,
  exchangeCode,
  exchangeLongLivedToken,
  listPages,
  listPermissions,
  listSelectedPageIds,
  getPage,
  getLinkedInstagramAccount,
  publishFacebookPost,
  createInstagramMediaContainer,
  waitForInstagramContainerReady,
  publishInstagramContainer,
  getFacebookPostInsights,
  getInstagramMediaInsights,
} from './meta-api'

describe('buildAuthorizationUrl', () => {
  it('includes client_id, redirect_uri, the five scopes, and state', () => {
    const url = buildAuthorizationUrl('APP123', 'https://x.test/callback', 'nonce-abc')
    expect(url).toContain('client_id=APP123')
    expect(url).toContain('redirect_uri=https%3A%2F%2Fx.test%2Fcallback')
    expect(url).toContain('state=nonce-abc')
    expect(url).toContain('pages_show_list')
    expect(url).toContain('instagram_content_publish')
  })

  // The post statistics (Rendimiento dialog) need the insights permissions;
  // without them Meta answers every metric with "—".
  it('asks for the Facebook and Instagram statistics permissions', () => {
    const url = buildAuthorizationUrl('APP123', 'https://x.test/callback', 'nonce-abc')
    expect(url).toContain('read_insights')
    expect(url).toContain('instagram_manage_insights')
  })

  // A person who once declined (or skipped) a permission is never asked
  // again unless the dialog says so; without it Meta silently reuses the
  // old answer and /me/accounts comes back empty.
  it('asks Meta to re-request permissions that were declined before', () => {
    const url = buildAuthorizationUrl('APP123', 'https://x.test/callback', 'nonce-abc')
    expect(url).toContain('auth_type=rerequest')
  })

  it('points at the Facebook login dialog host, not the Graph API host', () => {
    // Found in final review: graph.facebook.com/.../dialog/oauth returns a
    // 400 "Unsupported get request" — the login dialog only exists on
    // www.facebook.com. Confirmed live against both hosts.
    const url = buildAuthorizationUrl('APP123', 'https://x.test/callback', 'nonce-abc')
    expect(url.startsWith('https://www.facebook.com/')).toBe(true)
  })
})

describe('listPermissions', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('splits /me/permissions into granted and declined names', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { permission: 'pages_show_list', status: 'declined' },
            { permission: 'instagram_basic', status: 'granted' },
            { permission: 'public_profile', status: 'granted' },
          ],
        }),
        { status: 200 },
      ),
    )
    const perms = await listPermissions('user-token')
    expect(perms).toEqual({ granted: ['instagram_basic', 'public_profile'], declined: ['pages_show_list'] })
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/me/permissions')
  })
})

describe('listSelectedPageIds', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('reads the Page ids picked in the dialog from debug_token granular scopes', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            granular_scopes: [
              { scope: 'pages_show_list', target_ids: ['p1'] },
              { scope: 'pages_manage_posts', target_ids: ['p1', 'p2'] },
              { scope: 'instagram_basic', target_ids: ['ig1'] },
              { scope: 'public_profile' },
            ],
          },
        }),
        { status: 200 },
      ),
    )
    const ids = await listSelectedPageIds({ userAccessToken: 'user-token', appId: 'APP', appSecret: 'SEC' })
    expect(ids).toEqual(['p1', 'p2'])
    const called = String(fetchSpy.mock.calls[0][0])
    expect(called).toContain('/debug_token')
    expect(called).toContain('input_token=user-token')
    expect(called).toContain('access_token=APP%7CSEC')
  })
})

describe('getPage', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('fetches one Page with its Page access token', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'p1', name: 'Solmit', access_token: 'pg-token' }), { status: 200 }),
    )
    const page = await getPage('p1', 'user-token')
    expect(page).toEqual({ id: 'p1', name: 'Solmit', access_token: 'pg-token' })
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/p1?fields=')
  })

  it('returns null when Meta gives no Page token', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'p1', name: 'Solmit' }), { status: 200 }),
    )
    expect(await getPage('p1', 'user-token')).toBeNull()
  })
})

describe('exchangeCode', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('returns the access token from a successful exchange', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'user-token-123' }), { status: 200 }),
    )
    const token = await exchangeCode({
      appId: 'APP123', appSecret: 'SECRET', redirectUri: 'https://x.test/callback', code: 'c0de',
    })
    expect(token).toBe('user-token-123')
  })

  it('throws when Meta responds with a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 400 }))
    await expect(
      exchangeCode({ appId: 'A', appSecret: 'S', redirectUri: 'https://x.test/callback', code: 'bad' }),
    ).rejects.toThrow()
  })
})

describe('exchangeLongLivedToken', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('returns the long-lived user token', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'long-lived-token' }), { status: 200 }),
    )
    const token = await exchangeLongLivedToken({ appId: 'A', appSecret: 'S', shortLivedToken: 'short' })
    expect(token).toBe('long-lived-token')
  })

  it('throws when Meta responds with a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 400 }))
    await expect(
      exchangeLongLivedToken({ appId: 'A', appSecret: 'S', shortLivedToken: 'short' }),
    ).rejects.toThrow()
  })
})

describe('listPages', () => {
  it('returns the pages array from /me/accounts', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'pg1', name: 'My Page', access_token: 'pg-token' }] }), { status: 200 }),
    )
    const pages = await listPages('user-token')
    expect(pages).toEqual([{ id: 'pg1', name: 'My Page', access_token: 'pg-token' }])
  })
})

describe('getLinkedInstagramAccount', () => {
  it('returns the linked IG account when present', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ instagram_business_account: { id: 'ig1', username: 'acme' } }), { status: 200 }),
    )
    const ig = await getLinkedInstagramAccount('pg1', 'pg-token')
    expect(ig).toEqual({ id: 'ig1', username: 'acme' })
  })

  it('returns null when there is no linked account', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }))
    const ig = await getLinkedInstagramAccount('pg1', 'pg-token')
    expect(ig).toBeNull()
  })
})

describe('publishFacebookPost', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('posts an image to /{pageId}/photos and returns the feed post id', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'photo1', post_id: 'pg1_123' }), { status: 200 }))
    const result = await publishFacebookPost({
      pageId: 'pg1',
      pageAccessToken: 'pg-token',
      mediaUrl: 'https://cdn.test/img.png',
      mediaKind: 'image',
      caption: 'Hello world',
    })
    expect(result).toEqual({ postId: 'pg1_123' })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/pg1/photos')
    expect((init as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBe(
      'Bearer pg-token',
    )
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({ url: 'https://cdn.test/img.png', caption: 'Hello world' })
  })

  it('falls back to the object id when photos has no post_id', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'photo1' }), { status: 200 }),
    )
    const result = await publishFacebookPost({
      pageId: 'pg1',
      pageAccessToken: 'pg-token',
      mediaUrl: 'https://cdn.test/img.png',
      mediaKind: 'image',
      caption: 'Hello',
    })
    expect(result).toEqual({ postId: 'photo1' })
  })

  it('posts a video to /{pageId}/videos', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'vid1' }), { status: 200 }))
    const result = await publishFacebookPost({
      pageId: 'pg1',
      pageAccessToken: 'pg-token',
      mediaUrl: 'https://cdn.test/clip.webm',
      mediaKind: 'video',
      caption: 'Watch this',
    })
    expect(result).toEqual({ postId: 'vid1' })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/pg1/videos')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({ file_url: 'https://cdn.test/clip.webm', description: 'Watch this' })
  })

  it('posts a text-only update to /{pageId}/feed when there is no media', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'feed1' }), { status: 200 }))
    const result = await publishFacebookPost({
      pageId: 'pg1',
      pageAccessToken: 'pg-token',
      mediaUrl: null,
      mediaKind: 'image',
      caption: 'No image today',
    })
    expect(result).toEqual({ postId: 'feed1' })
    const [url] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/pg1/feed')
  })

  it('throws when Meta responds with a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 400 }))
    await expect(
      publishFacebookPost({
        pageId: 'pg1',
        pageAccessToken: 'pg-token',
        mediaUrl: null,
        mediaKind: 'image',
        caption: 'x',
      }),
    ).rejects.toThrow()
  })
})

describe('createInstagramMediaContainer', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('creates an image container with image_url', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'container1' }), { status: 200 }))
    const result = await createInstagramMediaContainer({
      igUserId: 'ig1',
      accessToken: 'tok',
      mediaUrl: 'https://cdn.test/img.png',
      mediaKind: 'image',
      caption: 'Hi',
    })
    expect(result).toEqual({ containerId: 'container1' })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/ig1/media')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({ image_url: 'https://cdn.test/img.png', caption: 'Hi' })
  })

  it('creates a video container with video_url and media_type VIDEO', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'container2' }), { status: 200 }))
    const result = await createInstagramMediaContainer({
      igUserId: 'ig1',
      accessToken: 'tok',
      mediaUrl: 'https://cdn.test/clip.webm',
      mediaKind: 'video',
      caption: 'Hi video',
    })
    expect(result).toEqual({ containerId: 'container2' })
    const [, init] = fetchSpy.mock.calls[0]!
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({ video_url: 'https://cdn.test/clip.webm', media_type: 'VIDEO', caption: 'Hi video' })
  })
})

describe('waitForInstagramContainerReady', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('resolves immediately when the container is already FINISHED', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 }),
    )
    await expect(
      waitForInstagramContainerReady({ containerId: 'c1', accessToken: 'tok', delayMs: 0 }),
    ).resolves.toBeUndefined()
  })

  it('polls until the container becomes FINISHED', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch')
    fetchSpy
      .mockResolvedValueOnce(new Response(JSON.stringify({ status_code: 'IN_PROGRESS' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status_code: 'IN_PROGRESS' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 }))
    await waitForInstagramContainerReady({ containerId: 'c1', accessToken: 'tok', delayMs: 0 })
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })

  it('throws when the container status is ERROR', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status_code: 'ERROR' }), { status: 200 }),
    )
    await expect(
      waitForInstagramContainerReady({ containerId: 'c1', accessToken: 'tok', delayMs: 0 }),
    ).rejects.toThrow()
  })

  it('throws after exceeding maxAttempts without finishing', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status_code: 'IN_PROGRESS' }), { status: 200 }),
    )
    await expect(
      waitForInstagramContainerReady({ containerId: 'c1', accessToken: 'tok', delayMs: 0, maxAttempts: 2 }),
    ).rejects.toThrow()
  })
})

describe('publishInstagramContainer', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('publishes the container and returns the post id', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'ig_post_1' }), { status: 200 }))
    const result = await publishInstagramContainer({
      igUserId: 'ig1',
      accessToken: 'tok',
      containerId: 'container1',
    })
    expect(result).toEqual({ postId: 'ig_post_1' })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/ig1/media_publish')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({ creation_id: 'container1' })
  })
})

describe('getFacebookPostInsights', () => {
  beforeEach(() => vi.restoreAllMocks())

  // 2026-12-03: Meta retired post_impressions* and post_engaged_users ("must
  // be a valid insights metric"). Checked live against Solmit's page: views,
  // unique viewers, reactions by type and activity by action type answer.
  const fbMetric = (name: string, value: unknown) =>
    new Response(JSON.stringify({ data: [{ name, values: [{ value }] }] }), { status: 200 })

  function mockFacebookMetrics(values: Record<string, unknown>) {
    return vi.spyOn(global, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const metric = new URL(String(input)).searchParams.get('metric')!
      return metric in values ? fbMetric(metric, values[metric]) : new Response('{}', { status: 400 })
    })
  }

  it('reads views, reach, reactions, comments and shares with the current metric names', async () => {
    const fetchSpy = mockFacebookMetrics({
      post_media_view: 150,
      post_total_media_view_unique: 120,
      post_reactions_by_type_total: { like: 9, love: 3 },
      post_activity_by_action_type: { like: 12, comment: 4, share: 2 },
    })
    const result = await getFacebookPostInsights('pg1_123', 'pg-token')
    expect(result).toEqual({ impressions: 150, reach: 120, reactions: 12, comments: 4, shares: 2 })
    const urls = fetchSpy.mock.calls.map(([u]) => String(u))
    expect(urls.every((u) => u.includes('/pg1_123/insights'))).toBe(true)
    expect(urls.some((u) => /post_impressions|post_engaged_users/.test(u))).toBe(false)
    const [, init] = fetchSpy.mock.calls[0]!
    expect((init as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBe(
      'Bearer pg-token',
    )
  })

  it('counts 0 reactions, comments and shares when Meta answers with no activity yet', async () => {
    mockFacebookMetrics({
      post_media_view: 3,
      post_total_media_view_unique: 2,
      post_reactions_by_type_total: {},
      post_activity_by_action_type: {},
    })
    const result = await getFacebookPostInsights('pg1_123', 'pg-token')
    expect(result).toEqual({ impressions: 3, reach: 2, reactions: 0, comments: 0, shares: 0 })
  })

  it('reports an unavailable metric as null, not a false 0', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }))
    const result = await getFacebookPostInsights('pg1_123', 'pg-token')
    expect(result).toEqual({ impressions: null, reach: null, reactions: null, comments: null, shares: null })
  })

  it('fetches each metric independently, so one deprecated/invalid metric name does not take the others down', async () => {
    // Meta rejects the WHOLE call with a 400 if any one requested
    // metric name is invalid — fetching one at a time means only that
    // metric's own result is lost.
    mockFacebookMetrics({ post_media_view: 150, post_reactions_by_type_total: { like: 5 } })
    const result = await getFacebookPostInsights('pg1_123', 'pg-token')
    expect(result).toEqual({ impressions: 150, reach: null, reactions: 5, comments: null, shares: null })
  })
})

describe('getInstagramMediaInsights', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('reads reach, likes, comments and saved by metric name', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { name: 'reach', values: [{ value: 300 }] },
            { name: 'likes', values: [{ value: 40 }] },
            { name: 'comments', values: [{ value: 5 }] },
            { name: 'saved', values: [{ value: 8 }] },
          ],
        }),
        { status: 200 },
      ),
    )
    const result = await getInstagramMediaInsights('ig_post_1', 'tok')
    expect(result).toEqual({ reach: 300, likes: 40, comments: 5, saved: 8 })
    const [url] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/ig_post_1/insights')
  })

  it('reports an unavailable metric as null, not a false 0', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }))
    const result = await getInstagramMediaInsights('ig_post_1', 'tok')
    expect(result).toEqual({ reach: null, likes: null, comments: null, saved: null })
  })
})
