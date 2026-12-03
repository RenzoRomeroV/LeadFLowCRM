import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Lazy, shared service-role client for the public Leads Web endpoints
// (RQ2026-1004). Mirrors src/lib/ai/admin-client.ts, src/lib/flows/admin-client.ts
// and src/lib/automations/admin-client.ts — these routes are called
// anonymously from a landing page's own domain, so there's no
// `auth.uid()` to scope a session client to.
let _adminClient: SupabaseClient | null = null

export function supabaseAdmin(): SupabaseClient {
  if (!_adminClient) {
    _adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
  }
  return _adminClient
}
