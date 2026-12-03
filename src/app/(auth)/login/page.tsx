"use client";

import { Suspense, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { supabaseAuthErrorKey } from "@/lib/auth/translate-error";
import {
  loginPrefill,
  readRememberedEmail,
  showCreateAccountLink,
  writeRememberedEmail,
} from "@/lib/auth/remember-email";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Lock, LogIn, Mail, UsersRound } from "lucide-react";

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

// localStorage has no change events we care about here.
const noopSubscribe = () => () => {};

// `useSearchParams` opts the component out of static prerendering
// unless it sits under a Suspense boundary. We split the form into
// a child component so the outer page can prerender while the form
// hydrates with the query string on the client.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}

function LoginPageInner() {
  const searchParams = useSearchParams();
  // Forwarded from `/join/<token>` when the visitor already has an
  // account. After a successful sign-in we send them to the join
  // page to accept rather than to /dashboard.
  const inviteToken = searchParams.get("invite");
  const t = useTranslations("LoginPage");
  const tAuthErrors = useTranslations("LibErrors.supabaseAuth");
  // Set by /auth/callback when an emailed link (confirmation, password
  // reset) could not be turned into a session — see src/lib/auth/callback.ts.
  const linkError = searchParams.get("error");
  const linkErrorMessage =
    linkError === "link_expired"
      ? t("linkExpired")
      : linkError === "link_invalid"
        ? t("linkInvalid")
        : null;

  // The remembered email lives in localStorage, which the server render
  // can't see. Reading it in a useState initializer made the server HTML
  // (unchecked) and the client (checked) disagree, so React kept the server
  // value. useSyncExternalStore renders '' on the server and the stored
  // value after hydration; the user's own edits are kept apart and win.
  const remembered = useSyncExternalStore(
    noopSubscribe,
    () => readRememberedEmail(browserStorage()),
    () => "",
  );
  const [emailInput, setEmail] = useState<string | null>(null);
  const [rememberInput, setRemember] = useState<boolean | null>(null);
  const { email, remember } = loginPrefill({ remembered, emailInput, rememberInput });
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const supabase = createClient();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    // "Recordarme" — same as the original LeadFlow: remember only the email.
    writeRememberedEmail(browserStorage(), remember ? email.trim() : null);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      const key = supabaseAuthErrorKey(error.message);
      setError(key ? tAuthErrors(key) : error.message);
      setLoading(false);
      return;
    }

    // Full-page navigation (not router.push) so the browser issues a
    // fresh top-level request that carries the just-written Supabase
    // auth cookies to the middleware gating /dashboard. A soft
    // client-side navigation can reach the protected route before the
    // server observes the new session, so the middleware bounces it
    // back to /login — which looks like the page "just refreshing"
    // instead of signing in (issue #365). Mirrors the deliberate full
    // reload the invite-accept flow already uses in join/[token].
    const destination = inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : "/dashboard";
    window.location.href = destination;
  };

  const inputClass =
    "h-11 border-slate-200 bg-white pl-10 text-slate-900 placeholder:text-slate-400 focus-visible:border-[#20b2a6] focus-visible:ring-[#20b2a6]/20";

  return (
    <>
      <div className="flex flex-col items-center text-center">
        <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#20b2a6]/10 text-[#20b2a6]">
          <UsersRound className="size-6" aria-hidden />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          {inviteToken ? t("titleAccept") : t("titleWelcome")}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          {inviteToken ? t("descAccept") : t("descWelcome")}
        </p>
      </div>

      <form onSubmit={handleLogin} className="mt-8 flex flex-col gap-5">
        {linkErrorMessage && !error && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {linkErrorMessage}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="email" className="font-semibold text-slate-700">
            {t("emailLabel")}
          </Label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder={t("emailPlaceholder")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className={inputClass}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="password" className="font-semibold text-slate-700">
            {t("passwordLabel")}
          </Label>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder={t("passwordPlaceholder")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className={`${inputClass} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t("hidePassword") : t("showPassword")}
              aria-pressed={showPassword}
              className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 text-sm">
          <label className="flex cursor-pointer items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="size-4 rounded border-slate-300 accent-[#20b2a6]"
            />
            {t("rememberMe")}
          </label>
          <Link href="/forgot-password" className="text-[#1e9c92] hover:text-[#167d75] hover:underline">
            {t("forgotPassword")}
          </Link>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="mt-1 h-11 w-full gap-2 bg-linear-to-r from-[#1e6fd9] to-[#20b2a6] text-base font-semibold text-white shadow-lg shadow-[#20b2a6]/25 transition-[filter,transform] hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
        >
          <LogIn className="size-4" aria-hidden />
          {loading ? t("signingIn") : t("signIn")}
        </Button>
      </form>

      {showCreateAccountLink(inviteToken) && inviteToken ? (
        <p className="mt-6 text-center text-sm text-slate-500">
          {t("noAccount")}{" "}
          <Link
            href={`/signup?invite=${encodeURIComponent(inviteToken)}`}
            className="font-medium text-[#1e9c92] hover:text-[#167d75]"
          >
            {t("createAccount")}
          </Link>
        </p>
      ) : null}
    </>
  );
}
