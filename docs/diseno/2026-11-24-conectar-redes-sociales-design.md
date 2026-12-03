# Conectar Redes Sociales (Facebook + Instagram) — Design

**Intent:** Port LeadFlow's "connect Facebook Page + linked Instagram Business account" flow into
CRM-Nuevo, reusing the same shared Meta App/portfolio (`META_APP_ID = 4503626783239538`) LeadFlow
already uses. Lets a CRM-Nuevo account connect its Facebook Page (and Instagram, if linked) with
standard Facebook Login — the same mechanism already proven live in LeadFlow today.

**Why now:** first of two features the user asked to port (WhatsApp Embedded Signup is deferred —
see [[Próximos Pasos (CRM-Nuevo)]], it needs a final production URL first). This one has no such
blocker: Meta allows several *valid OAuth redirect URIs* on one app simultaneously, so CRM-Nuevo's
current Vercel URL can be added now, and the final domain added later with zero rework.

## Goals
- Connect exactly one Facebook Page + its linked Instagram Business account per CRM-Nuevo
  account (same "one page per owner" MVP scope LeadFlow shipped with).
- Reuse the already-approved, already-working permission set — no new Meta App Review.
- Store the Page access token encrypted (same AES-256-GCM `encrypt()`/`decrypt()` already used
  for `whatsapp_config`).
- Let the user disconnect and reconnect (replaces, not duplicates).

## Non-goals (this iteration)
- **Ad account / "Boost post" (`ads_management`)** — LeadFlow itself treats this as best-effort
  and still pending Meta's Advanced Access review for real clients. Out of scope here; can be
  added later the same way LeadFlow did (`_upsert_ad_account_best_effort`), as its own task.
- Posting/publishing to the connected Page or Instagram — this task only connects the account.
  Publishing is separate, future scope.
- Multiple Pages per account — same single-page MVP constraint LeadFlow chose.

## Constraints
- Must use the **existing shared Meta App** (`META_APP_ID`) — not a new app, not new App Review.
- Token encryption must use the project's existing `encrypt`/`decrypt`
  (`src/lib/whatsapp/encryption.ts`) — reuse, don't reinvent.
- Admin-only to connect/disconnect (`requireRole('admin')`, same gate as `whatsapp_config`).
- Rate-limited the same way other admin-config endpoints are (`checkRateLimit` +
  `RATE_LIMITS.whatsappAdmin`-style budget).

## Approach
Standard OAuth **redirect** flow (not a JS-SDK popup like WhatsApp Embedded Signup — Facebook
Login for a Page/Instagram connection doesn't need one):
1. `GET /api/social/connect` — admin-only. Generates a random CSRF nonce, stores it in a
   short-lived (10 min) `httpOnly`/`secure`/`sameSite=lax` cookie, and redirects the browser to
   Facebook's OAuth dialog (`client_id`, `redirect_uri`, `response_type=code`,
   `scope=pages_show_list,pages_manage_posts,pages_read_engagement,instagram_basic,instagram_content_publish`,
   `state=<nonce>`) — same five permissions LeadFlow already has approved and uses today.
2. `GET /api/social/callback?code&state` — verifies `state` against the cookie (mismatch/missing
   → reject), exchanges `code` for a user access token (`GET /oauth/access_token` — **with**
   `redirect_uri` this time, unlike WhatsApp Embedded Signup: this is the classic OAuth dialog
   flow, where Meta requires the exact `redirect_uri` used in step 1), calls `GET /me/accounts`
   for the user's Pages, takes the first one, checks
   `GET /{page_id}?fields=instagram_business_account{id,username}` for a linked Instagram
   account, encrypts the Page access token, and upserts into `social_accounts` (one row for
   `facebook`, one more for `instagram` if linked). Redirects back to
   `/settings?tab=social&connected=1` (or `&error=<code>` on failure).
3. `GET /api/social/accounts` — list the connected account(s) for the panel.
   `DELETE /api/social/accounts/{id}` — disconnect (deletes the row; nothing to revoke on Meta's
   side beyond that, matching LeadFlow's behavior).

**My call — CSRF state:** a signed-cookie nonce rather than a JWT (LeadFlow's
`issue_facebook_oauth_state`) — CRM-Nuevo has no existing JWT-state helper, and a cookie round
trip is simpler and equally safe for a same-origin redirect flow.

## Schema
New migration `supabase/migrations/061_social_accounts.sql`:
```sql
CREATE TABLE IF NOT EXISTS social_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram')),
  external_id TEXT NOT NULL,
  name TEXT NOT NULL,
  access_token TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(account_id, platform)
);
ALTER TABLE social_accounts ENABLE ROW LEVEL SECURITY;
-- policy: account members manage their own account's rows (same shape as whatsapp_config's).
```

## Files
- `supabase/migrations/061_social_accounts.sql` (new)
- `src/lib/social/meta-api.ts` (new) — `buildAuthorizationUrl`, `exchangeCode`, `listPages`,
  `getLinkedInstagramAccount`
- `src/lib/social/oauth-state.ts` (new) — nonce generate/verify + cookie helpers
- `src/app/api/social/connect/route.ts` (new)
- `src/app/api/social/callback/route.ts` (new)
- `src/app/api/social/accounts/route.ts` (new) — `GET`/`DELETE`
- `src/components/settings/social-accounts.tsx` (new) — panel: connect button, connected
  account card(s) (platform icon, name, disconnect button), handles `?connected=1`/`?error=`
  toasts
- `src/components/settings/settings-sections.ts` (edit) — add `'social'` section
  (`group: 'workspace'`, icon `Share2` or similar from `lucide-react`)
- `src/app/(dashboard)/settings/page.tsx` (edit) — wire `<SocialAccountsPanel />` into the panel
  map
- `messages/{en,es,pt,ko}.json` (edit) — `Settings.sections.social` + panel copy keys

## What's left to the builder
- Exact UI copy/wording per locale (plain, matches existing panel tone).
- Exact icon choice for the rail (`Share2`/`Link2`/similar — cosmetic, not load-bearing).
- Error-state copy for each Meta failure mode (no pages found, no permission granted, token
  exchange failed) — mirror the `metaFailure`/`explainMetaError` pattern already used in
  `whatsapp/config/route.ts` for consistent tone, reusing the same explain-helper if it
  generalizes, writing a small Facebook-specific one otherwise.

## One manual prerequisite (not code)
Before this can be tested live, CRM-Nuevo's callback URL
(`https://crm-new-lemon.vercel.app/api/social/callback`) needs to be added to the Meta App's
**Valid OAuth Redirect URIs** list (Meta for Developers → Facebook Login → Settings). This is a
dashboard click, not an API call — flagging it so it isn't missed before the first live test.
`META_APP_ID` also needs to be added to CRM-Nuevo's Vercel production env (not currently set).
