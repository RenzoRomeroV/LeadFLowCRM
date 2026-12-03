"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

/**
 * Landing page for Nexus "Entrar como" (Super Admin). The one-time token
 * travels in the URL fragment (#token=…), which never reaches server logs;
 * it is wiped from the address bar right away and redeemed once.
 */
export default function ImpersonatePage() {
  const t = useTranslations("Impersonate");
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const fragment = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    const params = new URLSearchParams(fragment);
    // #token=… → Nexus "Entrar como"; #link=… → SuperAdmin "Entrar a la cuenta".
    const nexusToken = params.get("token") ?? "";
    const linkHash = params.get("link") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      if (!nexusToken && !linkHash) {
        setError("invalid_token");
        return;
      }
      try {
        const res = await fetch(
          nexusToken ? "/api/auth/nexus-impersonate" : "/api/auth/link-session",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(nexusToken ? { token: nexusToken } : { token_hash: linkHash }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setError(data.error ?? "session_failed");
          return;
        }
        // Full navigation so every server component reads the new session.
        window.location.replace("/dashboard");
      } catch {
        setError("unavailable");
      }
    })();
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="max-w-sm text-center">
        {error ? (
          <>
            <p className="text-base font-semibold">{t("failed")}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {t.has(`errors.${error}`) ? t(`errors.${error}`) : t("errors.session_failed")}
            </p>
            <Link
              href="/login"
              className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              {t("goLogin")}
            </Link>
          </>
        ) : (
          <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("signingIn")}
          </p>
        )}
      </div>
    </div>
  );
}
