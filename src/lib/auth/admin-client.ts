import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Lazy, shared service-role client for the SuperAdmin area
// (RQ2026-1003). Mirrors src/lib/ai/admin-client.ts,
// src/lib/flows/admin-client.ts, src/app/api/public/leads-web/admin-client.ts
// — cross-tenant reads/writes never go through a session-scoped
// client, only this one, and only from requirePlatformAdmin()'s
// own check plus the /api/superadmin/* routes.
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
