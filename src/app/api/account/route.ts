// ============================================================
// /api/account
//
//   GET   — current caller's account + role. Any member.
//   PATCH — rename the account.                  Admin+.
//
// Why both verbs share a route file
//   They speak about the same singular resource (the caller's
//   account) and reuse the same `requireRole` plumbing. Splitting
//   them across files would duplicate the `account_id` lookup
//   without buying anything.
// ============================================================

import { NextResponse } from "next/server";

import {
  requireRole,
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/account";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { isUuid } from "@/lib/api/v1/pagination";
import { getT } from "@/lib/i18n/translate";

const t = getT("Api");

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    return NextResponse.json({
      account: ctx.account,
      role: ctx.role,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

const MAX_NAME_LEN = 80;

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole("admin");

    // Per-user limit on admin-class mutations. Bounds accidental
    // abuse (script run in a loop) and a compromised admin session
    // spamming renames. Each admin endpoint keys its own bucket so
    // one route doesn't starve another.
    const limit = checkRateLimit(
      `admin:rename:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const rawBody = await request.json().catch(() => null);
    const body =
      rawBody && typeof rawBody === "object"
        ? (rawBody as { name?: unknown; leads_web_user_id?: unknown })
        : null;

    const hasName = body && "name" in body;
    const hasLeadsWebUserId = body && "leads_web_user_id" in body;
    if (!hasName && !hasLeadsWebUserId) {
      return NextResponse.json(
        { error: t('account.nameMustBeString') },
        { status: 400 },
      );
    }

    const update: { name?: string; leads_web_user_id?: string | null } = {};

    if (hasName) {
      const rawName = body!.name;
      if (typeof rawName !== "string") {
        return NextResponse.json(
          { error: t('account.nameMustBeString') },
          { status: 400 },
        );
      }
      const name = rawName.trim();
      if (name.length === 0) {
        return NextResponse.json(
          { error: t('account.nameEmpty') },
          { status: 400 },
        );
      }
      if (name.length > MAX_NAME_LEN) {
        return NextResponse.json(
          { error: t('account.nameTooLong', { max: MAX_NAME_LEN }) },
          { status: 400 },
        );
      }
      update.name = name;
    }

    if (hasLeadsWebUserId) {
      const raw = body!.leads_web_user_id;
      if (raw === null) {
        update.leads_web_user_id = null;
      } else if (typeof raw !== "string" || !isUuid(raw)) {
        return NextResponse.json(
          { error: t('account.leadsWebUserIdInvalid') },
          { status: 400 },
        );
      } else {
        // The designated user must be a member of this same account —
        // this module is visible to exactly one of THIS account's
        // people, never an arbitrary user id (RQ2026-1004).
        const { data: member } = await ctx.supabase
          .from("profiles")
          .select("user_id")
          .eq("account_id", ctx.accountId)
          .eq("user_id", raw)
          .maybeSingle();
        if (!member) {
          return NextResponse.json(
            { error: t('account.leadsWebUserIdNotMember') },
            { status: 400 },
          );
        }
        update.leads_web_user_id = raw;
      }
    }

    // RLS allows this UPDATE because accounts_update requires
    // `is_account_member(id, 'admin')`, and requireRole already
    // guaranteed the caller is admin+.
    const { data, error } = await ctx.supabase
      .from("accounts")
      .update(update)
      .eq("id", ctx.accountId)
      .select("id, name, leads_web_user_id")
      .single();

    if (error) {
      console.error("[PATCH /api/account] update error:", error);
      return NextResponse.json(
        { error: t('account.updateFailed') },
        { status: 500 },
      );
    }

    return NextResponse.json({
      account: {
        id: data.id,
        name: data.name,
        leadsWebUserId: data.leads_web_user_id ?? null,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
