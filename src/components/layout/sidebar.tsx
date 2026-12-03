"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useSidebarCollapsed } from "@/hooks/use-sidebar-collapsed";
import { showOnboardingNav } from "@/lib/onboarding/nav";
import {
  Bell,
  Bot,
  CalendarClock,
  ChartNoAxesCombined,
  Crown,
  GitBranch,
  Heart,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Target,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Receipt,
  Rocket,
  Settings,
  Shield,
  TrendingUp,
  User,
  UserCog,
  UserSearch,
  Users,
  UsersRound,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";

// Per-role chip metadata used in the sidebar's account strip + the
// Members tab roster. Keeping this near both consumers in a single
// place avoids drift between the two surfaces — when a designer
// wants to recolour "agent" rows, this is the one diff.
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    // Amber: scarce, immutable, "the boss" — gets visual emphasis.
    className:
      "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    // Primary-tinted: significant but not as scarce as owner.
    className:
      "border-primary/40 bg-primary/10 text-primary",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    // Neutral slate: the operational default.
    className:
      "border-border bg-muted text-foreground",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    // Muted slate: read-only role; visually quieter than agent.
    className:
      "border-border bg-card text-muted-foreground",
  },
};
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavItem {
  href: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  /**
   * When true, the nav row renders a small "Beta" chip after the label.
   * Purely informational — doesn't affect routing or access.
   */
  beta?: boolean;
}

/** `leadsWeb` marks the entries gated by identity instead of role (Leads
 *  Web and Tracking Solmit, same designated user) — see
 *  its filter below, right before the render. */
const navItems: (NavItem & { leadsWeb?: boolean; prospecting?: boolean })[] = [
  { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
  { href: "/inbox", labelKey: "inbox", icon: MessageSquare },
  { href: "/notifications", labelKey: "notifications", icon: Bell },
  { href: "/contacts", labelKey: "contacts", icon: Users },
  { href: "/pipelines", labelKey: "pipelines", icon: GitBranch },
  { href: "/broadcasts", labelKey: "broadcasts", icon: Radio },
  { href: "/automations", labelKey: "automations", icon: Zap },
  { href: "/flows", labelKey: "flows", icon: Workflow, beta: true },
  { href: "/calendario", labelKey: "calendario", icon: CalendarClock },
  { href: "/leads-web", labelKey: "leadsWeb", icon: UserSearch, leadsWeb: true },
  { href: "/tracking-solmit", labelKey: "trackingSolmit", icon: ChartNoAxesCombined, leadsWeb: true },
  { href: "/agents", labelKey: "aiAgents", icon: Bot },
  { href: "/publicidad", labelKey: "publicidad", icon: Megaphone },
  { href: "/prospeccion", labelKey: "prospeccion", icon: Target, prospecting: true },
  { href: "/primeros-pasos", labelKey: "onboarding", icon: Rocket },
];

const bottomNavItems: NavItem[] = [
  { href: "/settings", labelKey: "settings", icon: Settings },
];

/**
 * SuperAdministrador (RQ2026-1003) is a completely SEPARATE nav, not
 * the regular one plus an extra item — a platform admin sees ONLY
 * these modules (Usuarios today; Salud/Consumo/Estadísticas join this
 * list as their own phases ship), never the regular CRM modules
 * (Bandeja, Contactos, Pipelines, etc.), and never Configuración for
 * their own throwaway personal account.
 */
const superAdminNavItems: NavItem[] = [
  { href: "/superadmin", labelKey: "superAdminUsers", icon: UsersRound },
  { href: "/superadmin/health", labelKey: "superAdminHealth", icon: Heart },
  { href: "/superadmin/consumption", labelKey: "superAdminConsumption", icon: Receipt },
  { href: "/superadmin/statistics", labelKey: "superAdminStatistics", icon: TrendingUp },
];

interface SidebarProps {
  /** Controlled on mobile by the Header's hamburger button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
  /** Resolved once by the dashboard shell (not here too — a second
   *  independent fetch of the same thing only stretched out first
   *  paint). `null` means "don't know yet". */
  isPlatformAdmin: boolean | null;
}

import { useTranslations } from "next-intl";

export function Sidebar({ open = false, onClose, isPlatformAdmin }: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { user, profile, profileLoading, account, accountRole, signOut } = useAuth();
  const totalUnread = useTotalUnread();
  const unreadNotifications = useUnreadNotifications();
  // Admin-only: agents/viewers never see the item and never trigger the fetch.
  const canSeeOnboarding = showOnboardingNav(accountRole);
  // Platform admins don't need the counter, so they skip the fetch too.
  const { checklist: onboardingChecklist, error: onboardingError } = useOnboarding(
    canSeeOnboarding && isPlatformAdmin === false,
  );
  const onboardingPending = onboardingError ? 0 : (onboardingChecklist?.pendingCount ?? 0);
  // Desktop-only collapse (icons only). Every collapsed class below is
  // `lg:`-prefixed, so the mobile drawer always stays full width.
  const { collapsed, toggle: toggleCollapsed } = useSidebarCollapsed();
  const whenCollapsed = (classes: string) => (collapsed ? classes : "");
  // Smooth collapse: the aside animates its width and clips its content,
  // icons never move (px-3 + px-3 centres a 16px icon in the 64px rail),
  // and text fades out instead of disappearing abruptly. `opacity-0`
  // (not display:none) keeps every label in the accessibility tree.
  const fadeText = cn(
    "whitespace-nowrap transition-opacity duration-200 ease-in-out",
    whenCollapsed("lg:opacity-0"),
  );

  // Leads Web (RQ2026-1004) is visible to exactly one designated
  // member — `account.leads_web_user_id` unset means nobody yet,
  // never "everyone." Every other item is unaffected by this filter.
  const canSeeLeadsWeb =
    !!user && !!account?.leads_web_user_id && user.id === account.leads_web_user_id;
  const visibleNavItems = navItems.filter(
    (item) =>
      (!item.leadsWeb || canSeeLeadsWeb) &&
      // Captador de Clientes: every member of the Solmit account (the one
      // with a Leads Web user set), not just the designated user.
      (!item.prospecting || !!account?.leads_web_user_id) &&
      (item.href !== "/primeros-pasos" || canSeeOnboarding),
  );
  // A SuperAdmin sees ONLY the SuperAdmin nav — two separate
  // experiences, not the regular one plus an extra item. While
  // isPlatformAdmin is still null (not yet resolved), both lists are
  // empty so neither flashes in before the real answer comes back.
  const mainNavItems =
    isPlatformAdmin === true ? superAdminNavItems : isPlatformAdmin === false ? visibleNavItems : [];
  const secondaryNavItems = isPlatformAdmin === false ? bottomNavItems : [];
  // Only surface the account-name strip when it actually carries
  // information. A solo user's personal account is named after them
  // (the 017 signup trigger seeds it from `full_name`), so showing it
  // here would just duplicate the user name in the footer below. Once
  // the account is renamed or the user joins a shared account, the
  // name diverges and the strip becomes meaningful — that's the signal
  // we gate on. Wait for the profile fetch to settle first, otherwise
  // the strip flashes in once the row resolves (a layout jump).
  const showAccountStrip =
    !profileLoading &&
    !!account?.name &&
    account.name !== profile?.full_name;

  // Close the drawer when route changes — users opened it to navigate,
  // so once they pick a destination the drawer should get out of the way.
  useEffect(() => {
    onClose?.();
    // Only pathname drives this — onClose identity doesn't need to re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Lock body scroll and allow Escape to close while the drawer is open on
  // mobile. No-ops on desktop because the sidebar isn't positioned there.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop — only exists on mobile and only when open. Clicking
          it closes the drawer. Hidden from lg+ since the sidebar is
          part of the main flex row there. */}
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-background/70 backdrop-blur-sm transition-opacity lg:hidden",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          // Mobile: fixed drawer that slides in from the left.
          "fixed inset-y-0 left-0 z-40 flex h-full w-64 flex-col border-r border-border bg-card",
          "transition-transform duration-200 ease-out will-change-transform",
          open ? "translate-x-0" : "-translate-x-full",
          // Desktop: static, always visible — reset all the mobile framing.
          // Width animates between full (w-60) and icons-only (w-16); content
          // is clipped while it shrinks so nothing wraps or jumps.
          "lg:static lg:z-0 lg:translate-x-0 lg:overflow-hidden lg:transition-[width] lg:duration-300 lg:ease-in-out",
          collapsed ? "lg:w-16" : "lg:w-60",
        )}
        aria-label={t("primaryNav")}
      >
        {/* Logo row. On mobile we put a close button here; on desktop the
            close button is hidden and the collapse toggle takes its place.
            Collapsed, the logo slides to zero width and fades, leaving the
            toggle. */}
        <div
          className={cn(
            "flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-4 transition-[padding,gap] duration-300 ease-in-out",
            // Collapsed: no gap + px-3.5 centres the 36px toggle in the 64px rail.
            whenCollapsed("lg:gap-0 lg:px-3.5"),
          )}
        >
          <Link
            href="/dashboard"
            className={cn(
              "flex min-w-0 items-center gap-2 overflow-hidden transition-[width,opacity] duration-300 ease-in-out",
              collapsed ? "lg:w-0 lg:opacity-0" : "lg:w-40",
            )}
          >
            {/* LeadFlow wordmark, one per theme (this app toggles dark mode with
                `data-mode="dark"` on <html>, not a `.dark` class):
                - light: trimmed copy of public/img/LeadFlow.png (navy "LEAD")
                - dark: same art with the navy text recoloured white
                Fixed size so it never reflows while the rail animates. */}
            <span className="flex shrink-0 items-center">
              <Image
                src="/img/leadflow-logo.png"
                alt="LeadFlow"
                width={567}
                height={207}
                priority
                className="h-12 w-auto in-data-[mode=dark]:hidden"
              />
              <Image
                src="/img/leadflow-logo-dark.png"
                alt="LeadFlow"
                width={567}
                height={207}
                priority
                className="hidden h-12 w-auto in-data-[mode=dark]:block"
              />
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeMenu")}
            className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? t("expandSidebar") : t("collapseSidebar")}
            aria-expanded={!collapsed}
            title={collapsed ? t("expandSidebar") : t("collapseSidebar")}
            className="group relative hidden h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:bg-muted lg:flex"
          >
            {collapsed ? (
              <>
                {/* Collapsed rail shows the LeadFlow mark (same as the tab icon);
                    on hover/focus it turns into the "expand" affordance. */}
                <Image
                  src="/img/Logo.png"
                  alt=""
                  width={318}
                  height={299}
                  className="h-7 w-auto transition-opacity duration-150 group-hover:opacity-0 group-focus-visible:opacity-0"
                />
                <PanelLeftOpen
                  aria-hidden
                  className="absolute h-5 w-5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              </>
            ) : (
              <PanelLeftClose className="h-5 w-5" />
            )}
          </button>
        </div>

        {/* Main navigation */}
        <nav className="flex-1 overflow-x-hidden overflow-y-auto scrollbar-none px-3 py-4">
          <ul className="flex flex-col gap-1">
            {mainNavItems.map((item) => {
              const isActive =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(item.href));

              const showUnreadDot =
                item.href === "/inbox" && totalUnread > 0 && !isActive;

              // Unlike the inbox dot, the notifications count stays visible
              // even while the page is active — it reflects unread state
              // (cleared by marking notifications read), not "currently
              // viewing this section".
              const showNotificationBadge =
                item.href === "/notifications" && unreadNotifications > 0;
              const showOnboardingBadge =
                item.href === "/primeros-pasos" && onboardingPending > 0;
              const label = t(item.labelKey as string);
              // Collapsed: the count moves onto the icon as a small bubble.
              const badgeCount = showNotificationBadge
                ? unreadNotifications
                : showOnboardingBadge
                  ? onboardingPending
                  : 0;

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    title={collapsed ? label : undefined}
                    className={cn(
                      // Taller on mobile so fingers can hit the row reliably (≥44px).
                      // Padding never changes, so the icon stays put while the rail animates.
                      "relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors lg:py-2",
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <span className="relative flex shrink-0">
                      <item.icon className="h-4 w-4" />
                      {/* Icon bubbles: rendered whenever there's something to show,
                          faded in only while collapsed (desktop only). */}
                      {badgeCount > 0 ? (
                        <span
                          aria-hidden
                          className={cn(
                            "absolute -top-2 -right-2.5 hidden h-4 min-w-4 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-semibold text-primary-foreground transition-opacity duration-200 lg:flex",
                            collapsed ? "lg:opacity-100" : "lg:opacity-0",
                          )}
                        >
                          {badgeCount > 9 ? "9+" : badgeCount}
                        </span>
                      ) : null}
                      {showUnreadDot ? (
                        <span
                          aria-hidden
                          className={cn(
                            "absolute -top-1 -right-1 hidden h-2 w-2 rounded-full bg-primary transition-opacity duration-200 lg:block",
                            collapsed ? "lg:opacity-100" : "lg:opacity-0",
                          )}
                        />
                      ) : null}
                    </span>
                    <span className={cn("flex-1", fadeText)}>{label}</span>
                    {item.beta && (
                      <span
                        aria-label={t("beta")}
                        className={cn(
                          "rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300",
                          fadeText,
                        )}
                      >
                        {t("beta")}
                      </span>
                    )}
                    {showUnreadDot && (
                      <span
                        aria-label={t("unreadConversations", { count: totalUnread })}
                        className={cn("relative flex h-2 w-2 shrink-0", fadeText)}
                      >
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
                      </span>
                    )}
                    {showNotificationBadge && (
                      <span
                        aria-label={t("unreadNotifications", { count: unreadNotifications })}
                        className={cn(
                          "flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground",
                          fadeText,
                        )}
                      >
                        {unreadNotifications > 9 ? "9+" : unreadNotifications}
                      </span>
                    )}
                    {showOnboardingBadge && (
                      <span
                        aria-label={t("onboardingPending", { count: onboardingPending })}
                        className={cn(
                          "flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground",
                          fadeText,
                        )}
                      >
                        {onboardingPending > 9 ? "9+" : onboardingPending}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>

          {secondaryNavItems.length > 0 ? <div className="my-4 border-t border-border" /> : null}

          <ul className="flex flex-col gap-1">
            {secondaryNavItems.map((item) => {
              const isActive = pathname.startsWith(item.href);
              const label = t(item.labelKey as string);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    title={collapsed ? label : undefined}
                    className={cn(
                      "relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors lg:py-2",
                      isActive
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    <span className={fadeText}>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* User section */}
        <div
          className={cn(
            "shrink-0 border-t border-border p-3 transition-[padding] duration-300 ease-in-out",
            whenCollapsed("lg:px-2"),
          )}
        >
          {/* Account name display — surfaced only when the account
              name differs from the user's own name (see
              `showAccountStrip`). For a default solo account the two
              match, so we hide it to avoid duplicating the user name
              below; for renamed or shared accounts it tells the user
              which account they're acting in. Hidden while collapsed. */}
          {showAccountStrip && account?.name ? (
            <div className={cn("mb-2 flex items-center gap-2 px-3 text-xs text-muted-foreground", whenCollapsed("lg:hidden"))}>
              <UsersRound className="size-3.5 shrink-0" />
              {/* `title=` exposes the full name on hover when it
                  gets truncated (long account names + narrow
                  sidebars). Cheap a11y win. */}
              <span className="truncate" title={account.name}>
                {account.name}
              </span>
              {accountRole ? (
                // Always render the chip — owners used to be
                // invisible here, which made them indistinguishable
                // from admins at a glance. Now everyone sees their
                // role (with a colour cue) regardless of tier.
                (() => {
                  const meta = ROLE_CHIP[accountRole];
                  const Icon = meta.icon;
                  return (
                    <span
                      className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider ${meta.className}`}
                    >
                      <Icon className="size-3" />
                      {t(meta.labelKey as string)}
                    </span>
                  );
                })()
              ) : null}
            </div>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              title={collapsed ? (profile?.full_name ?? t("defaultUser")) : undefined}
              className={cn(
                // Footer px-2 + trigger px-2 centres the 32px avatar in the 64px rail;
                // padding animates instead of jumping.
                "relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-[background-color,padding] duration-300 ease-in-out hover:bg-muted/60 focus:bg-muted/60 focus:outline-none data-popup-open:bg-muted/60",
                whenCollapsed("lg:px-2"),
              )}
            >
              <Avatar className="size-8 shrink-0">
                {profile?.avatar_url ? (
                  <AvatarImage
                    src={profile.avatar_url}
                    alt={profile.full_name ?? t("defaultAvatar")}
                  />
                ) : null}
                <AvatarFallback className="bg-primary/10 text-sm font-medium text-primary">
                  {profile?.full_name?.charAt(0)?.toUpperCase() ??
                    profile?.email?.charAt(0)?.toUpperCase() ??
                    "U"}
                </AvatarFallback>
              </Avatar>
              <div className={cn("min-w-0 flex-1", fadeText)}>
                <p className="truncate text-sm font-medium text-foreground">
                  {profile?.full_name ?? t("defaultUser")}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {profile?.email ?? ""}
                </p>
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="top"
              sideOffset={6}
              className="min-w-56 bg-popover text-popover-foreground ring-border"
            >
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=profile"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <User className="size-4" />
                {t("menuProfile")}
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=whatsapp"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <Settings className="size-4" />
                {t("menuSettings")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem
                onClick={signOut}
                className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
              >
                <LogOut className="size-4" />
                {t("menuSignOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
    </>
  );
}
