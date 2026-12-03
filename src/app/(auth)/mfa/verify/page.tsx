"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ShieldCheck } from "lucide-react";

export default function MfaVerifyPage() {
  const t = useTranslations("MfaVerifyPage");
  const supabase = createClient();

  const [factorId, setFactorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        window.location.href = "/login";
        return;
      }
      const { data } = await supabase.auth.mfa.listFactors();
      const verified = (data?.totp ?? []).find((f) => f.status === "verified");
      if (!verified) {
        window.location.href = "/mfa/enroll";
        return;
      }
      setFactorId(verified.id);
      setLoading(false);
    })();
  }, [supabase]);

  async function handleTotpSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/mfa/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId, code }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? t("invalidCode"));
        setSubmitting(false);
        return;
      }
      window.location.href = "/dashboard";
    } catch {
      setError(t("invalidCode"));
      setSubmitting(false);
    }
  }

  async function handleRecoverySubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/mfa/redeem-recovery-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? t("invalidRecoveryCode"));
        setSubmitting(false);
        return;
      }
      window.location.href = "/dashboard";
    } catch {
      setError(t("invalidRecoveryCode"));
      setSubmitting(false);
    }
  }

  return (
    <div className="w-full">
      <Card className="w-full overflow-visible bg-transparent py-0 shadow-none ring-0 [&_[data-slot=card-content]]:px-0 [&_[data-slot=card-header]]:px-0">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <ShieldCheck className="h-6 w-6 text-primary" />
          </div>
          <CardTitle className="text-xl text-foreground">{t("title")}</CardTitle>
          <CardDescription className="text-muted-foreground">
            {useRecoveryCode ? t("descriptionRecovery") : t("description")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-center text-sm text-muted-foreground">{t("loading")}</p>
          ) : (
            <form
              onSubmit={useRecoveryCode ? handleRecoverySubmit : handleTotpSubmit}
              className="flex flex-col gap-4"
            >
              {error && (
                <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}
              <div className="flex flex-col gap-2">
                <Label htmlFor="code" className="text-muted-foreground">
                  {useRecoveryCode ? t("recoveryCodeLabel") : t("codeLabel")}
                </Label>
                <Input
                  id="code"
                  inputMode={useRecoveryCode ? "text" : "numeric"}
                  maxLength={useRecoveryCode ? 19 : 6}
                  placeholder={useRecoveryCode ? "XXXX-XXXX-XXXX-XXXX" : "123456"}
                  value={code}
                  onChange={(e) =>
                    setCode(useRecoveryCode ? e.target.value : e.target.value.replace(/\D/g, ""))
                  }
                  required
                  className="border-border bg-muted text-center text-lg tracking-widest text-foreground"
                />
              </div>
              <Button
                type="submit"
                disabled={submitting || (useRecoveryCode ? code.trim().length === 0 : code.length !== 6)}
                className="mt-2 h-10 w-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? t("verifying") : t("verify")}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setUseRecoveryCode((v) => !v);
                  setCode("");
                  setError(null);
                }}
                className="self-center text-sm text-primary hover:text-primary/80"
              >
                {useRecoveryCode ? t("useTotpInstead") : t("useRecoveryCodeInstead")}
              </button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
