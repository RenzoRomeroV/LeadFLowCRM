import { throwMetaError } from '@/lib/whatsapp/meta-api'

const GRAPH_BASE = 'https://graph.facebook.com/v22.0'
// The login dialog lives on www.facebook.com, not the Graph API host —
// graph.facebook.com/.../dialog/oauth returns a 400 "Unsupported get
// request" (confirmed live). Every other call in this file is a real
// Graph API call and stays on GRAPH_BASE.
const OAUTH_DIALOG_BASE = 'https://www.facebook.com/v22.0'

// read_insights / instagram_manage_insights: post statistics (Rendimiento
// dialog). Until Meta approves them, only people with a role on the app get
// them; everyone else connects as before, without statistics.
const SCOPES =
  'pages_show_list,pages_manage_posts,pages_read_engagement,instagram_basic,instagram_content_publish,read_insights,instagram_manage_insights'

export function buildAuthorizationUrl(appId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES,
    // Re-ask for any permission the person declined on an earlier connect;
    // otherwise Meta silently reuses that answer ("continue with your
    // previous settings") and no Page is shared.
    auth_type: 'rerequest',
    state,
  })
  return `${OAUTH_DIALOG_BASE}/dialog/oauth?${params.toString()}`
}

export interface GrantedPermissions {
  granted: string[]
  declined: string[]
}

/** GET /me/permissions — which scopes the person actually granted. */
export async function listPermissions(userAccessToken: string): Promise<GrantedPermissions> {
  const response = await fetch(`${GRAPH_BASE}/me/permissions`, {
    headers: { Authorization: `Bearer ${userAccessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  const data = (await response.json()) as { data?: { permission: string; status: string }[] }
  const rows = data.data ?? []
  return {
    granted: rows.filter((p) => p.status === 'granted').map((p) => p.permission),
    declined: rows.filter((p) => p.status !== 'granted').map((p) => p.permission),
  }
}

export interface ExchangeCodeArgs {
  appId: string
  appSecret: string
  redirectUri: string
  code: string
}

export async function exchangeCode(args: ExchangeCodeArgs): Promise<string> {
  const params = new URLSearchParams({
    client_id: args.appId,
    client_secret: args.appSecret,
    redirect_uri: args.redirectUri,
    code: args.code,
  })
  const response = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`)
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  const data = (await response.json()) as { access_token: string }
  return data.access_token
}

export interface ExchangeLongLivedTokenArgs {
  appId: string
  appSecret: string
  shortLivedToken: string
}

// A Page access token's lifetime is inherited from the user token it was
// minted from: pages fetched with a short-lived user token get a
// short-lived Page token (~1-2h), while pages fetched with a long-lived
// user token get a long-lived (effectively non-expiring) Page token. The
// code-exchange token from the OAuth dialog is always short-lived, so
// this runs before listPages().
export async function exchangeLongLivedToken(args: ExchangeLongLivedTokenArgs): Promise<string> {
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: args.appId,
    client_secret: args.appSecret,
    fb_exchange_token: args.shortLivedToken,
  })
  const response = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`)
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  const data = (await response.json()) as { access_token: string }
  return data.access_token
}

export interface FacebookPage {
  id: string
  name: string
  access_token: string
}

export async function listPages(userAccessToken: string): Promise<FacebookPage[]> {
  const response = await fetch(`${GRAPH_BASE}/me/accounts`, {
    headers: { Authorization: `Bearer ${userAccessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  const data = (await response.json()) as { data: FacebookPage[] }
  return data.data
}

const PAGE_SCOPES = new Set(['pages_show_list', 'pages_manage_posts', 'pages_read_engagement'])

/**
 * The Page ids the person ticked in Meta's dialog, read from the user
 * token's `granular_scopes` (GET /debug_token with the app token).
 * /me/accounts omits Pages that are owned by a business portfolio and
 * reached through it (listing those needs business_management), but the
 * picked ids are always here.
 */
export async function listSelectedPageIds(args: {
  userAccessToken: string
  appId: string
  appSecret: string
}): Promise<string[]> {
  const params = new URLSearchParams({
    input_token: args.userAccessToken,
    access_token: `${args.appId}|${args.appSecret}`,
  })
  const response = await fetch(`${GRAPH_BASE}/debug_token?${params.toString()}`)
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  const data = (await response.json()) as {
    data?: { granular_scopes?: { scope: string; target_ids?: string[] }[] }
  }
  const ids = new Set<string>()
  for (const g of data.data?.granular_scopes ?? []) {
    if (!PAGE_SCOPES.has(g.scope)) continue
    for (const id of g.target_ids ?? []) ids.add(id)
  }
  return [...ids]
}

/** GET /{page_id} with its Page access token; null when Meta gives no token. */
export async function getPage(pageId: string, userAccessToken: string): Promise<FacebookPage | null> {
  const response = await fetch(
    `${GRAPH_BASE}/${encodeURIComponent(pageId)}?fields=${encodeURIComponent('id,name,access_token')}`,
    { headers: { Authorization: `Bearer ${userAccessToken}` } },
  )
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  const data = (await response.json()) as Partial<FacebookPage>
  if (!data.id || !data.access_token) return null
  return { id: data.id, name: data.name ?? data.id, access_token: data.access_token }
}

export interface LinkedInstagramAccount {
  id: string
  username: string | null
}

export async function getLinkedInstagramAccount(
  pageId: string,
  pageAccessToken: string,
): Promise<LinkedInstagramAccount | null> {
  const url = `${GRAPH_BASE}/${pageId}?fields=${encodeURIComponent('instagram_business_account{id,username}')}`
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${pageAccessToken}` },
  })
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  const data = (await response.json()) as { instagram_business_account?: LinkedInstagramAccount }
  return data.instagram_business_account ?? null
}

// ============================================================
// Publishing (RQ2026-1001 Fase C)
// ============================================================

export type AdMediaKind = 'image' | 'video'

async function postJson(
  url: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    await throwMetaError(response, `Meta API error: ${response.status}`)
  }
  return (await response.json()) as Record<string, unknown>
}

export interface PublishFacebookPostArgs {
  pageId: string
  pageAccessToken: string
  /** Public URL of the already-uploaded image/video, or null to post
   *  text only (Facebook allows this; Instagram never does). */
  mediaUrl: string | null
  mediaKind: AdMediaKind
  caption: string
}

/**
 * Publish a Page post — a photo post (`/photos`) or video post
 * (`/videos`) when there's media, a plain feed post (`/feed`) when
 * there isn't. Each endpoint takes the media by its public URL, so
 * there's no upload step: the asset already lives in the `ad-media`
 * bucket.
 */
export async function publishFacebookPost(
  args: PublishFacebookPostArgs,
): Promise<{ postId: string }> {
  const { pageId, pageAccessToken, mediaUrl, mediaKind, caption } = args

  if (!mediaUrl) {
    const data = await postJson(`${GRAPH_BASE}/${pageId}/feed`, pageAccessToken, { message: caption })
    return { postId: data.id as string }
  }

  if (mediaKind === 'video') {
    const data = await postJson(`${GRAPH_BASE}/${pageId}/videos`, pageAccessToken, {
      file_url: mediaUrl,
      description: caption,
    })
    return { postId: data.id as string }
  }

  // The /photos endpoint's `id` is the photo object, not the feed post
  // — `post_id` (present once the photo is published to the feed, which
  // is the default) is the one that matters for the library/Fase E.
  const data = await postJson(`${GRAPH_BASE}/${pageId}/photos`, pageAccessToken, {
    url: mediaUrl,
    caption,
  })
  return { postId: (data.post_id as string | undefined) ?? (data.id as string) }
}

export interface CreateInstagramMediaContainerArgs {
  igUserId: string
  accessToken: string
  mediaUrl: string
  mediaKind: AdMediaKind
  caption: string
}

/**
 * Step 1 of Instagram's two-step publish flow: create a media
 * container. Images are usually ready immediately; videos need
 * `waitForInstagramContainerReady` before `publishInstagramContainer`
 * will succeed.
 */
export async function createInstagramMediaContainer(
  args: CreateInstagramMediaContainerArgs,
): Promise<{ containerId: string }> {
  const { igUserId, accessToken, mediaUrl, mediaKind, caption } = args
  const body =
    mediaKind === 'video'
      ? { video_url: mediaUrl, media_type: 'VIDEO', caption }
      : { image_url: mediaUrl, caption }
  const data = await postJson(`${GRAPH_BASE}/${igUserId}/media`, accessToken, body)
  return { containerId: data.id as string }
}

export interface WaitForInstagramContainerReadyArgs {
  containerId: string
  accessToken: string
  /** Ms between polls. Tests pass 0; production uses the 3s default. */
  delayMs?: number
  maxAttempts?: number
}

/**
 * Poll an Instagram media container until it's ready to publish
 * (`FINISHED`). Instagram processes video containers asynchronously —
 * `media_publish` on one that isn't ready yet fails — so this is
 * required before publishing a video (image containers are typically
 * already FINISHED on the first check, so this resolves in one call).
 * Bounded by `maxAttempts` (default 20 × 3s = 60s) so a stuck container
 * fails the request instead of hanging it.
 */
export async function waitForInstagramContainerReady(
  args: WaitForInstagramContainerReadyArgs,
): Promise<void> {
  const { containerId, accessToken, delayMs = 3000, maxAttempts = 20 } = args
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const response = await fetch(
      `${GRAPH_BASE}/${containerId}?fields=status_code`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    )
    if (!response.ok) {
      await throwMetaError(response, `Meta API error: ${response.status}`)
    }
    const data = (await response.json()) as { status_code?: string }
    if (data.status_code === 'FINISHED') return
    if (data.status_code === 'ERROR') {
      throw new Error('Instagram media container failed to process (status ERROR).')
    }
    if (attempt < maxAttempts && delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
  throw new Error('Instagram media container timed out before it was ready to publish.')
}

export interface PublishInstagramContainerArgs {
  igUserId: string
  accessToken: string
  containerId: string
}

/** Step 2 of Instagram's publish flow: publish a ready container. */
export async function publishInstagramContainer(
  args: PublishInstagramContainerArgs,
): Promise<{ postId: string }> {
  const { igUserId, accessToken, containerId } = args
  const data = await postJson(`${GRAPH_BASE}/${igUserId}/media_publish`, accessToken, {
    creation_id: containerId,
  })
  return { postId: data.id as string }
}

// ============================================================
// Insights (RQ2026-1001 Fase E)
// ============================================================

/** A metric's value: a count, or counts by type (e.g. reactions: { like: 3 }). */
type InsightValue = number | Record<string, number>

interface InsightsMetric {
  name: string
  values?: { value?: InsightValue }[]
}

interface InsightsResponse {
  data?: InsightsMetric[]
}

/**
 * Fetch each requested metric in its OWN request rather than one
 * combined call. Meta's Insights endpoint rejects the ENTIRE request
 * with a 400 if even one requested metric name is invalid/deprecated
 * for that object — found in review: Page/media Insights metric names
 * have churned across API versions, so a single bad name would
 * otherwise take every metric down with it. Fetching independently
 * means the metrics that are still valid still come back; a metric
 * that fails (or that Meta's response simply omits) is left OUT of the
 * map rather than defaulted to 0, so callers can tell "reported as
 * zero" apart from "unavailable" instead of showing a false zero.
 */
async function getInsights(
  objectId: string,
  accessToken: string,
  metrics: string[],
): Promise<Map<string, InsightValue>> {
  const byName = new Map<string, InsightValue>()
  await Promise.all(
    metrics.map(async (metric) => {
      try {
        const url = `${GRAPH_BASE}/${objectId}/insights?metric=${metric}`
        const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } })
        if (!response.ok) return
        const data = (await response.json()) as InsightsResponse
        for (const m of data.data ?? []) {
          const value = m.values?.[0]?.value
          if (typeof value === 'number' || (value != null && typeof value === 'object')) {
            byName.set(m.name, value)
          }
        }
      } catch {
        // This one metric is unavailable — the others still get a
        // chance.
      }
    }),
  )
  return byName
}

/** `null` means Meta didn't report this metric (deprecated name,
 *  insufficient permission, or a transient failure on that one metric)
 *  — distinct from an actual reported value of 0. */
export interface FacebookPostInsights {
  /** Times the post was shown on screen ("views"). */
  impressions: number | null
  reach: number | null
  reactions: number | null
  comments: number | null
  shares: number | null
}

/**
 * Page-post Insights. Meta retired post_impressions* and post_engaged_users
 * in 2025 ("must be a valid insights metric"); these names were checked
 * live on 2026-12-03. Reactions and comments come from insights metrics
 * (object values) because reading the post's comments/reactions edges
 * needs pages_read_user_content, which LeadFlow doesn't ask for. The
 * per-metric fetch means a renamed metric degrades to `null` for just
 * that field.
 */
export async function getFacebookPostInsights(
  postId: string,
  pageAccessToken: string,
): Promise<FacebookPostInsights> {
  const byName = await getInsights(postId, pageAccessToken, [
    'post_media_view',
    'post_total_media_view_unique',
    'post_reactions_by_type_total',
    'post_activity_by_action_type',
  ])
  const reactionsByType = byName.get('post_reactions_by_type_total')
  const activity = byName.get('post_activity_by_action_type')
  const count = (v: InsightValue | undefined, key: string) =>
    v == null ? null : typeof v === 'object' ? (v[key] ?? 0) : null
  return {
    impressions: asNumber(byName.get('post_media_view')),
    reach: asNumber(byName.get('post_total_media_view_unique')),
    reactions:
      reactionsByType != null && typeof reactionsByType === 'object'
        ? Object.values(reactionsByType).reduce((a, b) => a + b, 0)
        : null,
    comments: count(activity, 'comment'),
    shares: count(activity, 'share'),
  }
}

function asNumber(v: InsightValue | undefined): number | null {
  return typeof v === 'number' ? v : null
}

export interface InstagramMediaInsights {
  reach: number | null
  likes: number | null
  comments: number | null
  saved: number | null
}

/** Media Insights for a published feed image/video post. `reach` is the
 *  stable metric to lead with — `impressions` was deprecated for some
 *  Instagram media types in recent API versions. */
export async function getInstagramMediaInsights(
  mediaId: string,
  accessToken: string,
): Promise<InstagramMediaInsights> {
  const byName = await getInsights(mediaId, accessToken, ['reach', 'likes', 'comments', 'saved'])
  return {
    reach: asNumber(byName.get('reach')),
    likes: asNumber(byName.get('likes')),
    comments: asNumber(byName.get('comments')),
    saved: asNumber(byName.get('saved')),
  }
}
