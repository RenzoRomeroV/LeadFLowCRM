import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  getFacebookPostInsights,
  getInstagramMediaInsights,
  type FacebookPostInsights,
  type InstagramMediaInsights,
} from '@/lib/social/meta-api'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

interface SocialPostRow {
  facebook_post_id: string | null
  instagram_post_id: string | null
}

interface SocialAccountRow {
  platform: string
  external_id: string
  access_token: string
}

/**
 * GET /api/publicidad/insights?post_id=…  (agent+)
 *
 * Returns live Graph API Insights for a published post's platforms.
 * Each platform is fetched independently — Meta's Insights API is
 * flaky in ways publishing isn't (too-new post, revoked permission,
 * metric churn), so one platform failing returns its own error
 * message rather than failing the whole request.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`social-insights:${userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const postId = new URL(request.url).searchParams.get('post_id') ?? ''
    if (!postId) {
      return NextResponse.json({ error: t('publicidad.postIdRequired') }, { status: 400 })
    }

    const { data: postData, error: postErr } = await supabase
      .from('social_posts')
      .select('facebook_post_id, instagram_post_id')
      .eq('id', postId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (postErr) {
      console.error('[publicidad/insights] post lookup error:', postErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
    const post = postData as SocialPostRow | null
    if (!post) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }
    if (!post.facebook_post_id && !post.instagram_post_id) {
      return NextResponse.json({ error: t('publicidad.notPublishedYet') }, { status: 400 })
    }

    const platforms = [
      post.facebook_post_id ? 'facebook' : null,
      post.instagram_post_id ? 'instagram' : null,
    ].filter((p): p is string => p != null)
    const { data: accountsData, error: accountsErr } = await supabase
      .from('social_accounts')
      .select('platform, external_id, access_token')
      .eq('account_id', accountId)
      .in('platform', platforms)
    if (accountsErr) {
      console.error('[publicidad/insights] social_accounts lookup error:', accountsErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
    const accountsByPlatform = new Map<string, SocialAccountRow>(
      ((accountsData ?? []) as SocialAccountRow[]).map((row) => [row.platform, row]),
    )

    let facebook: FacebookPostInsights | null = null
    let facebookError: string | null = null
    if (post.facebook_post_id) {
      const account = accountsByPlatform.get('facebook')
      if (!account) {
        facebookError = t('publicidad.platformNotConnected', { platform: 'Facebook' })
      } else {
        try {
          facebook = await getFacebookPostInsights(post.facebook_post_id, decrypt(account.access_token))
        } catch (err) {
          console.error('[publicidad/insights] facebook insights failed:', err)
          facebookError = err instanceof Error ? err.message : t('publicidad.insightsFailed')
        }
      }
    }

    let instagram: InstagramMediaInsights | null = null
    let instagramError: string | null = null
    if (post.instagram_post_id) {
      const account = accountsByPlatform.get('instagram')
      if (!account) {
        instagramError = t('publicidad.platformNotConnected', { platform: 'Instagram' })
      } else {
        try {
          instagram = await getInstagramMediaInsights(post.instagram_post_id, decrypt(account.access_token))
        } catch (err) {
          console.error('[publicidad/insights] instagram insights failed:', err)
          instagramError = err instanceof Error ? err.message : t('publicidad.insightsFailed')
        }
      }
    }

    return NextResponse.json({ facebook, facebookError, instagram, instagramError })
  } catch (err) {
    return toErrorResponse(err)
  }
}
