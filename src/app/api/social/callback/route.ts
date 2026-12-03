import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getBaseUrl } from '@/lib/base-url'
import { encrypt } from '@/lib/whatsapp/encryption'
import {
  exchangeCode,
  exchangeLongLivedToken,
  getLinkedInstagramAccount,
  getPage,
  listPages,
  listPermissions,
  listSelectedPageIds,
  type FacebookPage,
} from '@/lib/social/meta-api'
import { POPUP_COOKIE_NAME, STATE_COOKIE_NAME } from '@/lib/social/oauth-state'
import { parseAppSecrets } from '@/lib/whatsapp/webhook-signature'

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return null
}

/**
 * /me/accounts omits Pages owned by a business portfolio (listing those
 * needs business_management), yet the Pages the person ticked in the
 * dialog are in the token's granular scopes and readable one by one.
 * Best effort: any failure means "none", and the caller reports no_pages.
 */
async function pagesPickedInDialog(
  userAccessToken: string,
  appId: string,
  appSecret: string,
): Promise<FacebookPage[]> {
  try {
    const ids = await listSelectedPageIds({ userAccessToken, appId, appSecret })
    const pages: FacebookPage[] = []
    for (const id of ids) {
      const page = await getPage(id, userAccessToken)
      if (page) pages.push(page)
    }
    console.warn('[social/callback] /me/accounts empty; pages picked in dialog:', ids, 'readable:', pages.length)
    return pages
  } catch (error) {
    console.warn('[social/callback] could not read the pages picked in the dialog:', error)
    return []
  }
}

/**
 * /me/accounts came back empty: tell apart "the page permission was not
 * given" (the person skipped or unticked it in Meta's dialog) from "the
 * account really manages no Page". Logged (names only, no tokens) so the
 * next failure can be read from the server logs.
 */
async function diagnoseNoPages(userAccessToken: string): Promise<'pages_declined' | 'no_pages'> {
  try {
    const perms = await listPermissions(userAccessToken)
    console.warn('[social/callback] no pages shared; permissions:', JSON.stringify(perms))
    return perms.granted.includes('pages_show_list') ? 'no_pages' : 'pages_declined'
  } catch (error) {
    console.warn('[social/callback] no pages shared; permissions lookup failed:', error)
    return 'no_pages'
  }
}

function redirectToSettings(request: Request, params: Record<string, string>) {
  const popup = readCookie(request, POPUP_COOKIE_NAME) === '1'
  const query = new URLSearchParams({ tab: 'social', ...params, ...(popup ? { popup: '1' } : {}) })
  return NextResponse.redirect(new URL(`/settings?${query.toString()}`, getBaseUrl(request)))
}

export async function GET(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`social-callback:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const url = new URL(request.url)
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    const cookieState = readCookie(request, STATE_COOKIE_NAME)

    if (!code || !state || !cookieState || state !== cookieState) {
      return redirectToSettings(request, { error: 'state_mismatch' })
    }

    const appId = process.env.META_APP_ID
    // META_APP_SECRET may list several comma-separated secrets (webhook
    // verification for other Apps); the first is the platform App's own.
    const appSecret = parseAppSecrets(process.env.META_APP_SECRET)[0]
    if (!appId || !appSecret) {
      console.error('[social/callback] META_APP_ID/META_APP_SECRET not configured')
      return redirectToSettings(request, { error: 'not_configured' })
    }

    try {
      // Meta-facing redirect_uri must be the exact absolute URL registered
      // with the app — resolved the same way as invite links, never a bare
      // env-var read that silently becomes "undefined/..." when unset.
      const redirectUri = `${getBaseUrl(request)}/api/social/callback`

      // Read everything from Meta BEFORE writing anything, so a failure
      // partway through (e.g. the Instagram lookup throws) never leaves a
      // half-connected account — the facebook row only gets written once
      // every read has already succeeded.
      const shortLivedToken = await exchangeCode({ appId, appSecret, redirectUri, code })
      // A Page token's lifetime is inherited from the user token it was
      // minted with: the code-exchange token is always short-lived
      // (~1-2h), so pages fetched with it would get a short-lived Page
      // token too. Exchanging for a long-lived user token first means the
      // stored Page token is long-lived (effectively non-expiring).
      const longLivedToken = await exchangeLongLivedToken({ appId, appSecret, shortLivedToken })
      let pages = await listPages(longLivedToken)
      if (pages.length === 0) {
        pages = await pagesPickedInDialog(longLivedToken, appId, appSecret)
      }
      if (pages.length === 0) {
        return redirectToSettings(request, { error: await diagnoseNoPages(longLivedToken) })
      }
      const page = pages[0]
      const ig = await getLinkedInstagramAccount(page.id, page.access_token)
      const encryptedToken = encrypt(page.access_token)

      const { error: fbError } = await supabase.from('social_accounts').upsert(
        {
          account_id: accountId,
          platform: 'facebook',
          external_id: page.id,
          name: page.name,
          access_token: encryptedToken,
        },
        { onConflict: 'account_id,platform' },
      )
      if (fbError) {
        console.error('[social/callback] failed to save facebook row:', fbError)
        return redirectToSettings(request, { error: 'connect_failed' })
      }

      if (ig) {
        const { error: igError } = await supabase.from('social_accounts').upsert(
          {
            account_id: accountId,
            platform: 'instagram',
            external_id: ig.id,
            name: ig.username ?? ig.id,
            access_token: encryptedToken,
          },
          { onConflict: 'account_id,platform' },
        )
        if (igError) {
          console.error('[social/callback] failed to save instagram row:', igError)
          return redirectToSettings(request, { error: 'connect_failed' })
        }
      } else {
        // Reconnecting to a Page with no linked Instagram account must not
        // leave a stale instagram row from a PREVIOUS Page's connection.
        await supabase
          .from('social_accounts')
          .delete()
          .eq('account_id', accountId)
          .eq('platform', 'instagram')
      }

      return redirectToSettings(request, { connected: '1' })
    } catch (error) {
      console.error('[social/callback] Meta connect failed:', error)
      return redirectToSettings(request, { error: 'connect_failed' })
    }
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in social callback GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
