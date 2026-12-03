"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";

/**
 * "What should this signed-in user see" for MFA (RQ2026-1003 Fase E).
 *
 * `null` means "still deciding" — the dashboard shell renders nothing
 * (not even a flash of real content) until this settles, same
 * tri-state pattern as usePlatformAdmin. This is the proactive,
 * good-UX redirect; getCurrentAccount() is the real server-side gate
 * that holds regardless of whether this hook ever ran.
 */
export type MfaGateStatus = "ok" | "enroll" | "verify";

export function useMfaGate(): MfaGateStatus | null {
  const { account, accountStatus } = useAuth();
  const [status, setStatus] = useState<MfaGateStatus | null>(null);

  useEffect(() => {
    if (accountStatus !== "ready" || !account) {
      return;
    }

    let cancelled = false;
    (async () => {
      if (!account.mfa_required) {
        if (!cancelled) setStatus("ok");
        return;
      }

      const supabase = createClient();
      const { data } = await supabase.auth.mfa.listFactors();
      const hasVerifiedTotp = (data?.totp ?? []).some((f) => f.status === "verified");
      if (cancelled) return;

      if (!hasVerifiedTotp) {
        setStatus("enroll");
        return;
      }

      try {
        const res = await fetch("/api/mfa/status");
        const body = (await res.json()) as { required: boolean; verified: boolean };
        if (cancelled) return;
        setStatus(body.required && !body.verified ? "verify" : "ok");
      } catch {
        if (!cancelled) setStatus("verify");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [account, accountStatus]);

  return status;
}
