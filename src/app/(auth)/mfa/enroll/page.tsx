"use client";

import { useEffect, useRef, useState } from "react";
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

type Step = "loading" | "scan" | "verifying" | "recovery-codes";

export default function MfaEnrollPage() {
  const t = useTranslations("MfaEnrollPage");
  const supabase = createClient();
  const enrollStarted = useRef(false);

  const [step, setStep] = useState<Step>("loading");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrDataUri, setQrDataUri] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  useEffect(() => {
    if (enrollStarted.current) return;
    enrollStarted.current = true;

    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        window.location.href = "/login";
        return;
      }

      const { data: factors } = await supabase.auth.mfa.listFactors();
      const hasVerified = (factors?.totp ?? []).some((f) => f.status === "verified");
      if (hasVerified) {
        window.location.href = "/mfa/verify";
        return;
      }

      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({ factorType: "totp" });
      if (enrollErr || !data) {
        setError(enrollErr?.message ?? t("enrollFailed"));
        return;
      }
      setFactorId(data.id);
      setQrDataUri(`data:image/svg+xml;utf-8,${encodeURIComponent(data.totp.qr_code)}`);
      setSecret(data.totp.secret);
      setStep("scan");
    })();
  }, [supabase, t]);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/mfa/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId, code, isEnrollment: true }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? t("invalidCode"));
        return;
      }
      setRecoveryCodes(body.recoveryCodes ?? []);
      setStep("recovery-codes");
    } catch {
      setError(t("invalidCode"));
    } finally {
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
          <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {step === "loading" && (
            <p className="text-center text-sm text-muted-foreground">{t("preparing")}</p>
          )}

          {step === "scan" && (
            <form onSubmit={handleVerify} className="flex flex-col gap-4">
              {error && (
                <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}
              {qrDataUri && (
                // eslint-disable-next-line @next/next/no-img-element -- QR is a one-off data: SVG, not a static asset Next's Image optimizer handles.
                <img
                  src={qrDataUri}
                  alt={t("qrAlt")}
                  className="mx-auto h-48 w-48 rounded-lg border border-border bg-white p-2"
                />
              )}
              {secret && (
                <p className="break-all rounded-lg border border-border bg-muted px-3 py-2 text-center font-mono text-xs text-muted-foreground">
                  {secret}
                </p>
              )}
              <div className="flex flex-col gap-2">
                <Label htmlFor="code" className="text-muted-foreground">
                  {t("codeLabel")}
                </Label>
                <Input
                  id="code"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  required
                  className="border-border bg-muted text-center text-lg tracking-widest text-foreground"
                />
              </div>
              <Button
                type="submit"
                disabled={submitting || code.length !== 6}
                className="mt-2 h-10 w-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? t("verifying") : t("verify")}
              </Button>
            </form>
          )}

          {step === "recovery-codes" && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">{t("recoveryCodesIntro")}</p>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted p-4 font-mono text-sm text-foreground">
                {recoveryCodes.map((rc) => (
                  <span key={rc}>{rc}</span>
                ))}
              </div>
              <label className="flex items-start gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={savedConfirmed}
                  onChange={(e) => setSavedConfirmed(e.target.checked)}
                  className="mt-1"
                />
                {t("recoveryCodesConfirm")}
              </label>
              <Button
                type="button"
                disabled={!savedConfirmed}
                onClick={() => {
                  window.location.href = "/dashboard";
                }}
                className="h-10 w-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {t("continue")}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
