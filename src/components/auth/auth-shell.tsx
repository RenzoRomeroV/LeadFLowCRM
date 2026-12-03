import Image from "next/image";
import { Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * Shared frame for every auth screen (login, MFA, password reset/forgot,
 * invitation signup, /join). White form panel on the left, team photo +
 * headline on the right (desktop only). The form panel uses `.force-light`
 * so its inputs and text keep the light tokens even when the app is in
 * dark mode.
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("AuthShell");
  const year = new Date().getFullYear();

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[30rem_1fr]">
      {/* Form panel — always light. */}
      {/* overflow-x-hidden: the entrance slide must never cause a horizontal scrollbar. */}
      <main className="force-light auth-brand relative flex flex-col overflow-x-hidden bg-white text-slate-900">
        {/* Solmit (the company behind LeadFlow), top-left of the white panel. */}
        <div className="px-8 pt-8">
          <Image src="/img/logoSolmit2.png" alt="Solmit" width={870} height={287} className="h-8 w-auto" />
        </div>
        <div className="auth-slide flex flex-1 flex-col items-center justify-center px-6 py-10 sm:px-10">
          <Image
            src="/img/leadflow-logo.png"
            alt="LeadFlow"
            width={567}
            height={207}
            priority
            className="mb-8 h-12 w-auto lg:hidden"
          />
          <div className="w-full max-w-sm">{children}</div>
        </div>
        <p className="px-10 pb-6 text-center text-xs text-balance text-slate-400">{t("copyright", { year })}</p>
      </main>

      {/* Brand panel — hidden on small screens. */}
      <aside className="relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between">
        <Image
          src="/img/login-team.jpg"
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) calc(100vw - 30rem), 100vw"
          className="auth-kenburns object-cover"
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(180deg,rgba(11,29,74,0.35)_0%,rgba(11,29,74,0.15)_35%,rgba(5,12,30,0.9)_100%)]"
        />
        <Image
          src="/img/leadflow-logo-dark.png"
          alt="LeadFlow"
          width={567}
          height={207}
          priority
          className="auth-rise relative m-10 h-14 w-auto self-end"
        />
        <div className="relative p-10 pt-0">
          <div className="max-w-xl">
            <span className="auth-rise inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-sm [animation-delay:0.2s]">
              <Sparkles className="size-3.5" aria-hidden />
              {t("badge")}
            </span>
            <h2 className="auth-rise mt-4 text-4xl leading-tight font-bold tracking-tight [animation-delay:0.35s] xl:text-5xl">
              {t("headline")}
            </h2>
            <p className="auth-rise mt-4 text-base text-slate-200 [animation-delay:0.5s]">{t("subheadline")}</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
