import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Lazy, shared service-role client for the site-visit log (Tracking
// Solmit etapa 2). The site_* tables have RLS on and no browser policy,
// so both the anonymous ingest endpoint and the module's read API (after
// its own Leads Web gate) go through the service role. Mirrors
// src/lib/automations/admin-client.ts.
let _adminClient: SupabaseClient | null = null

export function siteTrackingAdmin(): SupabaseClient {
  if (!_adminClient) {
    _adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
  }
  return _adminClient
}
