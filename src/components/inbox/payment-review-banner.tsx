"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Banknote, Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useMediaBlobUrl } from "@/hooks/use-media-blob-url";
import { formatCurrency } from "@/lib/currency";
import { flagLabelKey } from "@/lib/payments/flag-labels";
import { createLatestGuard } from "@/lib/payments/latest-wins";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Payment } from "@/types";

interface PaymentReviewBannerProps {
  conversationId: string;
  /** Changes whenever the thread's messages/conversation change over
   *  realtime; the banner re-fetches the open payment on each change. */
  refreshKey: string;
}

const OPEN = ["awaiting_voucher", "in_review"];
const KNOWN_ERRORS = [
  "operation_repeated",
  "forbidden",
  "invalid_amount",
  "not_in_review",
  "not_found",
];

/**
 * Banner above the composer for a conversation with an open payment.
 * It never confirms anything itself: the buttons only call the decision
 * route, which enforces who may decide.
 */
export function PaymentReviewBanner({
  conversationId,
  refreshKey,
}: PaymentReviewBannerProps) {
  const t = useTranslations("Payments.banner");
  const tRoot = useTranslations();
  const { user, accountId, canManageMembers } = useAuth();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [voucherUrl, setVoucherUrl] = useState<string | undefined>();
  const [isApprover, setIsApprover] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [operation, setOperation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server found this operation number in another attempt: needs an explicit "confirm anyway".
  const [seenWarning, setSeenWarning] = useState(false);

  const guardRef = useRef(createLatestGuard());
  const voucherRef = useRef<{ id: string; url: string | undefined } | null>(null);

  const load = useCallback(async () => {
    const guard = guardRef.current;
    const token = guard.next();
    const supabase = createClient();
    const { data } = await supabase
      .from("payments")
      .select("*")
      .eq("conversation_id", conversationId)
      .in("status", OPEN)
      .order("created_at", { ascending: false })
      .limit(1);
    if (!guard.isCurrent(token)) return;
    const p = ((data ?? [])[0] as Payment | undefined) ?? null;
    setPayment(p);
    const lastId = p?.voucher_message_ids?.[p.voucher_message_ids.length - 1];
    if (!lastId) {
      voucherRef.current = null;
      setVoucherUrl(undefined);
      return;
    }
    // Same voucher as before: keep the thumbnail, skip the extra query.
    if (voucherRef.current?.id === lastId) return;
    const { data: msg } = await supabase
      .from("messages")
      .select("media_url")
      .eq("id", lastId)
      .maybeSingle();
    if (!guard.isCurrent(token)) return;
    const url = (msg as { media_url?: string } | null)?.media_url ?? undefined;
    voucherRef.current = { id: lastId, url };
    setVoucherUrl(url);
  }, [conversationId]);

  useEffect(() => {
    const guard = guardRef.current;
    return () => guard.invalidate();
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const userId = user?.id;
  useEffect(() => {
    if (!accountId || !userId || canManageMembers) return;
    let alive = true;
    createClient()
      .from("payment_settings")
      .select("approver_user_ids")
      .eq("account_id", accountId)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return;
        const ids =
          (data as { approver_user_ids?: string[] } | null)?.approver_user_ids ?? [];
        setIsApprover(ids.includes(userId));
      });
    return () => {
      alive = false;
    };
  }, [accountId, userId, canManageMembers]);

  const { src: thumb } = useMediaBlobUrl(voucherUrl);

  if (!payment) return null;

  const canDecide = canManageMembers || isApprover;
  const inReview = payment.status === "in_review";
  const currency = payment.currency;
  const check = payment.ai_check;
  const method = payment.method_kind ? t(`method.${payment.method_kind}`) : null;
  const readAmount = payment.amount ?? check?.amount ?? null;
  const readOperation = payment.operation_number ?? check?.operationNumber ?? null;

  const openForm = () => {
    setAmount(String(readAmount ?? payment.expected_amount ?? ""));
    setOperation(readOperation ?? "");
    setError(null);
    setSeenWarning(false);
    setFormOpen(true);
  };

  const decide = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/payments/${payment.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        const code = j.error ?? "";
        if (code === "operation_seen") {
          setSeenWarning(true);
          return;
        }
        setError(t(`errors.${KNOWN_ERRORS.includes(code) ? code : "generic"}`));
        if (code === "not_in_review" || code === "not_found") await load();
        return;
      }
      setFormOpen(false);
      toast.success(t(body.decision === "confirm" ? "confirmed" : "markedNotReceived"));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const submitConfirm = (acknowledgeRepeated = false) => {
    const n = Number(amount.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) {
      setError(t("errors.invalid_amount"));
      return;
    }
    void decide({
      decision: "confirm",
      amount: n,
      operationNumber: operation.trim(),
      ...(acknowledgeRepeated ? { acknowledgeRepeated: true } : {}),
    });
  };

  const repeatedFlag = !!check?.flags.includes("operation_repeated");

  return (
    <div className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
      <div className="flex items-start gap-3">
        <Banknote className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium">
            {t(inReview ? "statusInReview" : "statusAwaiting")}
          </p>
          <p className="text-xs">
            {t("expected", {
              amount:
                payment.expected_amount != null
                  ? formatCurrency(payment.expected_amount, currency)
                  : t("unknown"),
            })}
            {inReview && (
              <>
                {" · "}
                {t("read", {
                  amount:
                    readAmount != null
                      ? formatCurrency(readAmount, currency)
                      : t("unknown"),
                })}
              </>
            )}
            {method && <> · {method}</>}
            {inReview && readOperation && (
              <>
                {" · "}
                {t("operation", { number: readOperation })}
              </>
            )}
          </p>
          {inReview && repeatedFlag && (
            <p
              role="alert"
              className="rounded border border-red-300 bg-red-50 px-2 py-1 text-xs font-medium text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
            >
              {t("repeatedWarning")}
            </p>
          )}
          {inReview && (
            <div className="text-xs">
              {!check ? (
                <span>{t("noAiReview")}</span>
              ) : check.flags.length === 0 ? (
                <span>{t("aiClean")}</span>
              ) : (
                <ul className="list-disc pl-4">
                  {check.flags.map((f) => (
                    <li key={f}>{tRoot(flagLabelKey(f))}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        {inReview && thumb && (
          <a href={thumb} target="_blank" rel="noreferrer" title={t("openVoucher")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumb}
              alt={t("openVoucher")}
              className="size-12 rounded border object-cover"
            />
          </a>
        )}
      </div>

      {inReview && canDecide && !formOpen && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={openForm} disabled={busy}>
            <Check className="size-4" /> {t("confirm")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => decide({ decision: "not_received" })}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <X className="size-4" />
            )}{" "}
            {t("notReceived")}
          </Button>
        </div>
      )}

      {inReview && canDecide && formOpen && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs">
            {t("amountLabel")}
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 h-8 w-32"
            />
          </label>
          <label className="text-xs">
            {t("operationLabel")}
            <Input
              value={operation}
              onChange={(e) => {
                setOperation(e.target.value);
                setSeenWarning(false);
              }}
              className="mt-1 h-8 w-44"
            />
          </label>
          {!seenWarning && (
            <Button size="sm" onClick={() => submitConfirm()} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} {t("confirmSubmit")}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setFormOpen(false)}
            disabled={busy}
          >
            {t("cancel")}
          </Button>
        </div>
      )}

      {inReview && canDecide && formOpen && seenWarning && (
        <div
          role="alert"
          className="mt-2 flex flex-wrap items-center gap-2 rounded border border-red-300 bg-red-50 px-2 py-1.5 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          <span className="font-medium">{t("repeatedWarning")}</span>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => submitConfirm(true)}
            disabled={busy}
          >
            {busy && <Loader2 className="size-4 animate-spin" />} {t("confirmAnyway")}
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
