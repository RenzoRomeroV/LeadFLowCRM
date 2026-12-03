"use client";

import { useEffect, useState } from "react";

/**
 * Whether the signed-in user is a SuperAdministrador (RQ2026-1003) —
 * a platform-wide allowlist, separate from the per-account role
 * system. `null` means "don't know yet" — the sidebar renders NEITHER
 * nav (regular or SuperAdmin-only) while this is null, so a SuperAdmin
 * never flashes the full regular nav first (these are two entirely
 * separate experiences, not one plus an extra item — see the design
 * doc's correction).
 *
 * The (dashboard) layout resolves this on the server and passes it as
 * `initial`, so the sidebar renders immediately with the right nav and
 * no client fetch happens. The fetch is only a fallback for callers
 * that don't have the server value.
 */
export function usePlatformAdmin(initial?: boolean): boolean | null {
  const [isPlatformAdmin, setIsPlatformAdmin] = useState<boolean | null>(initial ?? null);

  useEffect(() => {
    if (initial !== undefined) return;
    let cancelled = false;
    fetch("/api/superadmin/me")
      .then((res) => (res.ok ? res.json() : { isPlatformAdmin: false }))
      .then((data: { isPlatformAdmin?: boolean }) => {
        if (!cancelled) setIsPlatformAdmin(data.isPlatformAdmin === true);
      })
      .catch(() => {
        if (!cancelled) setIsPlatformAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initial]);

  return isPlatformAdmin;
}
