"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { useMfaGate } from "@/hooks/use-mfa-gate";
import { usePlatformAdmin } from "@/hooks/use-platform-admin";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";

// Auth-gated dashboard shell. Extracted from the layout so the layout
// itself can stay a server component and export metadata (noindex) —
// client components can't export Next's metadata object.

function DashboardShellInner({
  children,
  initialIsPlatformAdmin,
}: {
  children: React.ReactNode;
  initialIsPlatformAdmin?: boolean;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("DashboardShell");
  const mfaGate = useMfaGate();
  // Resolved ONCE here, not inside <Sidebar> too — it used to be, and
  // the duplicate fetch overlapped with every other first-paint call
  // (whatsapp/health, mfa/status), stretching out how long the sidebar
  // sat empty. Passed down as a prop now.
  const isPlatformAdmin = usePlatformAdmin(initialIsPlatformAdmin);

  // Sidebar drawer state — only used on mobile. On lg+ the sidebar is
  // always visible and this stays at `false` (ignored by the component).
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  // A SuperAdmin has their own ordinary personal account (the signup
  // trigger gives every user one) — landing on /dashboard showed ITS
  // empty onboarding checklist ("Conecta tu WhatsApp"…) under a sidebar
  // that already said Usuarios/Salud/Consumo, which read as broken.
  // Their real home is /superadmin.
  useEffect(() => {
    if (isPlatformAdmin === true && pathname === "/dashboard") {
      router.push("/superadmin");
    }
  }, [isPlatformAdmin, pathname, router]);

  // RQ2026-1003 Fase E: a full-page navigation (not router.push) so the
  // browser carries a fresh request past the /mfa pages' own session
  // check, same reasoning as the login page's own full reload. This is
  // NOT part of the render-blocking condition below — it used to be,
  // which made every single login wait on the profile fetch AND the
  // mfa-gate check before showing anything at all, even for the common
  // case (mfa_required: false) where there was never anything to wait
  // for. getCurrentAccount() is the real, hard, server-side gate; this
  // is just the redirect for a clean UX, same spirit as how a
  // suspended/deleted account only gets a reactive banner, not a block.
  useEffect(() => {
    if (mfaGate === "enroll") {
      window.location.href = "/mfa/enroll";
    } else if (mfaGate === "verify") {
      window.location.href = "/mfa/verify";
    }
  }, [mfaGate]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Reports this tab's online/away presence once we know a user is
          signed in. Headless — renders nothing. */}
      <PresenceHeartbeat />
      {/* Desktop alerts for new customer messages (opt-in via Settings →
          Your profile). Headless — renders nothing. */}
      <BrowserNotificationsListener />
      <Sidebar open={sidebarOpen} onClose={closeSidebar} isPlatformAdmin={isPlatformAdmin} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header onOpenSidebar={() => setSidebarOpen(true)} />
        {/* Thinner horizontal padding on mobile so cards have room to breathe. */}
        <main className="relative flex-1 overflow-y-auto scrollbar-none p-4 sm:p-6">
          {/* Above every page: writes are being rejected and here's why.
              Renders nothing unless the account/role failed to resolve. */}
          <AccountAccessAlert />
          {children}
        </main>
      </div>
    </div>
  );
}

export function DashboardShell({
  children,
  initialIsPlatformAdmin,
}: {
  children: React.ReactNode;
  /** Resolved by the server layout so the sidebar never waits on a client fetch. */
  initialIsPlatformAdmin?: boolean;
}) {
  return (
    <AuthProvider>
      <DashboardShellInner initialIsPlatformAdmin={initialIsPlatformAdmin}>{children}</DashboardShellInner>
    </AuthProvider>
  );
}
