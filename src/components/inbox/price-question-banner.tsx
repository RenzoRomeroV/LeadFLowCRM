"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Tag } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { createLatestGuard } from "@/lib/payments/latest-wins";
import {
  formatPrice,
  formatSkipped,
  parsePriceInput,
  priceSourceLabelKey,
  shouldOfferUpdateEverywhere,
  type SkippedFragment,
} from "@/lib/prices/ui-helpers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PriceQuestion } from "@/types";

interface PriceQuestionBannerProps {
  conversationId: string;
  customerName: string | null;
  /** Changes whenever the thread's messages/conversation change over
   *  realtime; the banner re-fetches the pending question on each change. */
  refreshKey: string;
}

const KNOWN_ERRORS = ["not_found", "not_pending", "forbidden", "invalid_price"];

/**
 * Banner above the composer while the AI waits for someone to confirm a
 * price. Buttons only call the server routes, which enforce who may answer.
 */
export function PriceQuestionBanner({
  conversationId,
  customerName,
  refreshKey,
}: PriceQuestionBannerProps) {
  const t = useTranslations("Agents.prices.banner");
  const tPanel = useTranslations("Agents.prices.panel");
  const tRoot = useTranslations();
  const { canManageMembers } = useAuth();
  const [question, setQuestion] = useState<PriceQuestion | null>(null);
  const [otherOpen, setOtherOpen] = useState(false);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After answering: offer to push that price everywhere (the question row is gone by then).
  const [followUp, setFollowUp] = useState<{
    conflictId: string;
    price: number;
    product: string;
  } | null>(null);
  // Fragments the server could not replace after "update everywhere".
  const [leftover, setLeftover] = useState<{ product: string; items: SkippedFragment[] } | null>(null);
  const guardRef = useRef(createLatestGuard());

  const load = useCallback(async () => {
    const guard = guardRef.current;
    const token = guard.next();
    const { data, error: readError } = await createClient()
      .from("price_questions")
      .select("*")
      .eq("conversation_id", conversationId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1);
    if (!guard.isCurrent(token)) return;
    // A read error is not "no question": keep the previous state and say so.
    if (readError) {
      setError(t("readFailed"));
      return;
    }
    setError((e) => (e === t("readFailed") ? null : e));
    setQuestion(((data ?? [])[0] as PriceQuestion | undefined) ?? null);
  }, [conversationId, t]);

  useEffect(() => {
    const guard = guardRef.current;
    return () => guard.invalidate();
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const fail = async (code: string) => {
    setError(t(`errors.${KNOWN_ERRORS.includes(code) ? code : "generic"}`));
    if (code === "not_found" || code === "not_pending") await load();
  };

  const send = async (body: { price: number } | { takeOver: true }) => {
    if (!question) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/ai/price-questions/${question.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        await fail(j.error ?? "");
        return;
      }
      setOtherOpen(false);
      setOther("");
      if ("price" in body) {
        toast.success(t("answered"));
        if (question.conflict_id && shouldOfferUpdateEverywhere(canManageMembers, question.conflict_id)) {
          setFollowUp({
            conflictId: question.conflict_id,
            price: body.price,
            product: question.product_name,
          });
          setLeftover(null);
        }
      } else {
        toast.success(t("tookOver"));
      }
      await load();
    } catch {
      setError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const updateEverywhere = async () => {
    if (!followUp) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/ai/price-conflicts/${followUp.conflictId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_price", price: followUp.price }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        error?: string;
        skipped?: SkippedFragment[];
      };
      if (!res.ok) {
        const code = j.error ?? "";
        const gone = code === "not_open" || code === "not_found";
        const known = ["invalid_price", "no_product_price", "save_failed"].includes(code);
        setError(t(`errors.${gone ? "conflict_gone" : known ? code : "generic"}`));
        if (gone) setFollowUp(null);
        return;
      }
      const left = j.skipped ?? [];
      if (left.length > 0) {
        // Partly applied: tell them what to fix by hand instead of claiming success.
        setLeftover({ product: followUp.product, items: left });
      } else {
        toast.success(t("updated"));
      }
      setFollowUp(null);
    } catch {
      setError(t("errors.generic"));
    } finally {
      setBusy(false);
    }
  };

  const cls =
    "border-t border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100";

  const leftoverNote = leftover && (
    <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">
      {t("checkByHand", {
        items: formatSkipped(leftover.items, leftover.product, {
          source: (src) => tRoot(priceSourceLabelKey(src)),
          reason: (k) => tPanel(`reasons.${k}`),
        }).join(", "),
      })}
    </p>
  );

  if (!question && !followUp && leftover) {
    return (
      <div className={cls}>
        {leftoverNote}
        <Button size="sm" variant="ghost" className="mt-1" onClick={() => setLeftover(null)}>
          {t("no")}
        </Button>
      </div>
    );
  }

  if (!question && followUp) {
    return (
      <div className={cls}>
        <p className="font-medium">{t("updateEverywhere", { price: formatPrice(followUp.price) })}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void updateEverywhere()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} {t("yes")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setFollowUp(null)} disabled={busy}>
            {t("no")}
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (!question) return null;

  const parsed = parsePriceInput(other);

  return (
    <div className={cls}>
      <div className="flex items-start gap-3">
        <Tag className="mt-0.5 size-4 shrink-0" />
        <p className="font-medium">
          {t("asks", {
            customer: customerName?.trim() || t("customerFallback"),
            product: question.product_name,
          })}
        </p>
      </div>

      {!otherOpen ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {[...new Set(question.options.map(Number))].map((price) => (
            <Button key={price} size="sm" disabled={busy} onClick={() => void send({ price })}>
              {busy && <Loader2 className="size-4 animate-spin" />} {formatPrice(price)}
            </Button>
          ))}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setOtherOpen(true)}>
            {t("otherPrice")}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void send({ takeOver: true })}>
            {t("takeOver")}
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs">
            {t("priceLabel")}
            <Input
              inputMode="decimal"
              value={other}
              onChange={(e) => setOther(e.target.value)}
              className="mt-1 h-8 w-32"
            />
          </label>
          <Button
            size="sm"
            disabled={busy || parsed == null}
            onClick={() => {
              if (parsed != null) void send({ price: parsed });
            }}
          >
            {busy && <Loader2 className="size-4 animate-spin" />} {t("send")}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOtherOpen(false)}>
            {t("cancel")}
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
