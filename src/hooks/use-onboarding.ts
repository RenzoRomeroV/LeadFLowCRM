"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createLatestGate } from "@/lib/onboarding/latest-gate";
import { deriveLoading, loadingOnReload } from "@/lib/onboarding/loading";
import type {
  OnboardingAction,
  OnboardingChecklist,
  OnboardingStepId,
} from "@/lib/onboarding/checklist";

/** Fired on window after a successful `act` so other instances (e.g. the sidebar) reload. */
export const ONBOARDING_CHANGED_EVENT = "onboarding:changed";

interface UseOnboardingResult {
  checklist: OnboardingChecklist | null;
  loading: boolean;
  error: boolean;
  reload: () => Promise<void>;
  act: (stepId: OnboardingStepId, action: OnboardingAction) => Promise<boolean>;
}

/**
 * "Primeros pasos" checklist state. With `enabled = false` it never
 * fetches. Reloads when the tab regains focus so the checklist reflects
 * work done elsewhere (e.g. after connecting WhatsApp in another tab).
 */
export function useOnboarding(enabled: boolean): UseOnboardingResult {
  const [checklist, setChecklist] = useState<OnboardingChecklist | null>(null);
  const [loading, setLoading] = useState(enabled);
  const hasChecklist = useRef(false);
  const [error, setError] = useState(false);
  const mounted = useRef(true);
  const gate = useRef(createLatestGate());
  const instanceId = useRef(Symbol("onboarding"));

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!enabled) return;
    const seq = gate.current.next();
    if (loadingOnReload(hasChecklist.current)) setLoading(true);
    try {
      const res = await fetch("/api/onboarding/status");
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { checklist: OnboardingChecklist };
      if (!mounted.current || !gate.current.isCurrent(seq)) return;
      hasChecklist.current = true;
      setChecklist(data.checklist);
      setError(false);
    } catch {
      if (!mounted.current || !gate.current.isCurrent(seq)) return;
      setError(true);
    } finally {
      if (mounted.current && gate.current.isCurrent(seq)) setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const onChanged = (e: Event) => {
      const source = (e as CustomEvent<{ source?: symbol }>).detail?.source;
      if (source === instanceId.current) return;
      void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(ONBOARDING_CHANGED_EVENT, onChanged);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(ONBOARDING_CHANGED_EVENT, onChanged);
    };
  }, [enabled, reload]);

  const act = useCallback(
    async (stepId: OnboardingStepId, action: OnboardingAction) => {
      if (!enabled) return false;
      const seq = gate.current.next();
      try {
        const res = await fetch("/api/onboarding/steps", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stepId, action }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { checklist: OnboardingChecklist };
        if (mounted.current && gate.current.isCurrent(seq)) {
          hasChecklist.current = true;
          setChecklist(data.checklist);
          setError(false);
          setLoading(false);
        }
        window.dispatchEvent(
          new CustomEvent(ONBOARDING_CHANGED_EVENT, {
            detail: { source: instanceId.current },
          }),
        );
        return true;
      } catch {
        return false;
      }
    },
    [enabled],
  );

  return {
    checklist,
    loading: deriveLoading({ enabled, loading, hasChecklist: checklist !== null, error }),
    error: enabled ? error : false,
    reload,
    act,
  };
}
