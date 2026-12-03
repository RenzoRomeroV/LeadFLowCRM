"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, Mail, SquareArrowOutUpRight } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrencyPrecise } from "@/lib/currency";

interface AccountConsumption {
  accountId: string;
  accountName: string;
  monthlyFeePen: number;
  totalCostPen: number;
  marginPen: number;
  hasUnpricedCalls: boolean;
}

export default function SuperAdminConsumptionPage() {
  const t = useTranslations("SuperAdmin.consumption");
  const [accounts, setAccounts] = useState<AccountConsumption[]>([]);
  const [usdToPenRate, setUsdToPenRate] = useState<number | null>(null);
  const [rateInput, setRateInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [savingRate, setSavingRate] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/superadmin/consumption");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) {
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as {
        accounts: AccountConsumption[];
        usdToPenRate: number;
      };
      setAccounts(data.accounts ?? []);
      setUsdToPenRate(data.usdToPenRate);
      setRateInput(String(data.usdToPenRate));
    } catch {
      toast.error(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveRate() {
    const rate = Number(rateInput);
    if (!(rate > 0)) {
      toast.error(t("exchangeRateInvalid"));
      return;
    }
    setSavingRate(true);
    try {
      const res = await fetch("/api/superadmin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usd_to_pen_rate: rate }),
      });
      if (!res.ok) {
        toast.error(t("actionFailed"));
        return;
      }
      toast.success(t("exchangeRateSaved"));
      void load();
    } catch {
      toast.error(t("actionFailed"));
    } finally {
      setSavingRate(false);
    }
  }

  async function sendReceipt(accountId: string) {
    setSendingId(accountId);
    try {
      const res = await fetch(`/api/superadmin/accounts/${accountId}/receipt`, {
        method: "POST",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || t("receiptFailed"));
        return;
      }
      toast.success(t("receiptSent"));
    } catch {
      toast.error(t("receiptFailed"));
    } finally {
      setSendingId(null);
    }
  }

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-24 text-center">
        <p className="text-sm text-muted-foreground">{t("forbidden")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t("pageTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
        </div>
        <div className="flex items-end gap-2">
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground">
              {t("exchangeRateLabel")}
            </label>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
              className="w-28"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={savingRate || usdToPenRate === null || Number(rateInput) === usdToPenRate}
            onClick={saveRate}
          >
            {t("saveRate")}
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("loading")}
        </p>
      ) : accounts.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">{t("colNro")}</th>
                <th className="px-4 py-2 font-medium">{t("colAccount")}</th>
                <th className="px-4 py-2 font-medium">{t("colTotal")}</th>
                <th className="px-4 py-2 font-medium">{t("colMonthlyFee")}</th>
                <th className="px-4 py-2 font-medium">{t("colMargin")}</th>
                <th className="px-4 py-2 font-medium">{t("colActions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {accounts.map((a, i) => (
                <tr key={a.accountId} className="hover:bg-muted/30">
                  <td className="px-4 py-3 text-muted-foreground">{i + 1}</td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/superadmin/consumption/${a.accountId}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {a.accountName}
                    </Link>
                    {a.hasUnpricedCalls && (
                      <span
                        title={t("unpricedWarning")}
                        className="ml-2 inline-flex items-center text-amber-400"
                      >
                        <AlertTriangle className="size-3.5" />
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {formatCurrencyPrecise(a.totalCostPen, "PEN")}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {formatCurrencyPrecise(a.monthlyFeePen, "PEN")}
                  </td>
                  <td
                    className={
                      a.marginPen < 0
                        ? "px-4 py-3 font-medium text-red-400"
                        : "px-4 py-3 font-medium text-emerald-400"
                    }
                  >
                    {formatCurrencyPrecise(a.marginPen, "PEN")}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <Link
                        href={`/superadmin/consumption/${a.accountId}`}
                        className={buttonVariants({ size: "sm", variant: "outline" })}
                      >
                        <SquareArrowOutUpRight className="mr-1 size-3.5" />
                        {t("actionDetail")}
                      </Link>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={sendingId === a.accountId}
                        onClick={() => sendReceipt(a.accountId)}
                      >
                        <Mail className="mr-1 size-3.5" />
                        {t("sendReceipt")}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
