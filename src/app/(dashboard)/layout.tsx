import type { Metadata } from "next";
import { getIsPlatformAdmin } from "@/lib/auth/platform-admin";
import { DashboardShell } from "./dashboard-shell";

// Server layout that declares "do not index" metadata for the authed app.
// robots.ts already disallows these paths at the crawler-level and
// middleware redirects unauthenticated visitors, so this is
// belt-and-suspenders — but SEO-critical if a URL ever leaks via a link
// shared externally.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Resolved here, on the server, so the sidebar's very first render
  // already knows which nav to show. It used to be a client fetch to
  // /api/superadmin/me after hydration, and the sidebar stayed blank
  // until it answered (seconds in dev, a visible gap in prod).
  const isPlatformAdmin = await getIsPlatformAdmin();
  return <DashboardShell initialIsPlatformAdmin={isPlatformAdmin}>{children}</DashboardShell>;
}
