"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCompactNumber, formatCurrencyPrecise } from "@/lib/currency";
import { BarChart } from "@/components/tremor/bar-chart";
import { buildDailyCostSeries } from "@/lib/superadmin/consumption-chart";

const DEFAULT_USD_TO_PEN_RATE = 3.8;

interface AccountSummary {
  id: string;
  name: string;
  monthlyFeePen: number;
}

interface UsageCall {
  id: string;
  mode: string;
  provider: string;
  model: string;
  costUsd: number | null;
  createdAt: string;
}

const MODE_LABEL_KEYS: Record<string, string> = {
  auto_reply: "modeChat",
  draft: "modeChat",
  ad_caption: "modeCaption",
  ad_video_storyboard: "modeVideo",
  ad_image: "modeImage",
};

export default function SuperAdminConsumptionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const t = useTranslations("SuperAdmin.consumption.detail");
  const router = useRouter();

  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [calls, setCalls] = useState<UsageCall[]>([]);
  const [usdToPenRate, setUsdToPenRate] = useState(DEFAULT_USD_TO_PEN_RATE);
  const [loading, setLoading] = useState(true);
  const [feeInput, setFeeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendingReceipt, setSendingReceipt] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [accountRes, callsRes, settingsRes] = await Promise.all([
        fetch(`/api/superadmin/accounts/${id}`),
        fetch(`/api/superadmin/accounts/${id}/consumption`),
        fetch(`/api/superadmin/settings`),
      ]);
      if (!accountRes.ok || !callsRes.ok) {
        toast.error(t("loadError"));
        return;
      }
      const accountData = (await accountRes.json()) as { account: AccountSummary };
      const callsData = (await callsRes.json()) as { calls: UsageCall[] };
      setAccount(accountData.account);
      setFeeInput(String(accountData.account.monthlyFeePen));
      setCalls(callsData.calls ?? []);
      if (settingsRes.ok) {
        const settingsData = (await settingsRes.json()) as { usdToPenRate: number };
        setUsdToPenRate(settingsData.usdToPenRate ?? DEFAULT_USD_TO_PEN_RATE);
      }
    } catch {
      toast.error(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveMonthlyFee() {
    const fee = Number(feeInput);
    if (!(fee > 0)) {
      toast.error(t("monthlyFeeInvalid"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/superadmin/accounts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthly_fee_pen: fee }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || t("actionFailed"));
        return;
      }
      setAccount(data.account);
      toast.success(t("monthlyFeeUpdated"));
    } catch {
      toast.error(t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function sendReceipt() {
    setSendingReceipt(true);
    try {
      const res = await fetch(`/api/superadmin/accounts/${id}/receipt`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || t("receiptFailed"));
        return;
      }
      toast.success(t("receiptSent"));
    } catch {
      toast.error(t("receiptFailed"));
    } finally {
      setSendingReceipt(false);
    }
  }

  if (loading || !account) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t("loading")}</p>;
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => router.push("/superadmin/consumption")}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t("back")}
      </button>

      <div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">{account.name}</h1>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("monthlyFeeLabel")}</label>
          <Input
            type="number"
            step="0.01"
            min="0"
            value={feeInput}
            onChange={(e) => setFeeInput(e.target.value)}
            className="w-32"
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || Number(feeInput) === account.monthlyFeePen}
          onClick={saveMonthlyFee}
        >
          {t("saveMonthlyFee")}
        </Button>
        <Button size="sm" variant="outline" disabled={sendingReceipt} onClick={sendReceipt}>
          <Mail className="mr-1 size-3.5" />
          {t("sendReceipt")}
        </Button>
      </div>

      {calls.length > 0 && (
        <div>
          <h2 className="mb-2 text-sm font-semibold text-foreground">{t("chartTitle")}</h2>
          <BarChart
            data={buildDailyCostSeries(calls, usdToPenRate).map((row) => ({
              day: new Date(row.date).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
              [t("modeChat")]: row.chat,
              [t("modeCaption")]: row.caption,
              [t("modeVideo")]: row.video,
              [t("modeImage")]: row.image,
            }))}
            index="day"
            categories={[t("modeChat"), t("modeCaption"), t("modeVideo"), t("modeImage")]}
            colors={["blue", "amber", "violet", "emerald"]}
            type="stacked"
            valueFormatter={(v) => `S/ ${formatCompactNumber(v)}`}
            yAxisWidth={56}
            className="h-[260px]"
          />
        </div>
      )}

      <div>
        <h2 className="mb-2 text-sm font-semibold text-foreground">{t("callsTitle")}</h2>
        {calls.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("colDate")}</th>
                  <th className="px-4 py-2 font-medium">{t("colType")}</th>
                  <th className="px-4 py-2 font-medium">{t("colModel")}</th>
                  <th className="px-4 py-2 font-medium">{t("colCost")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calls.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3 text-muted-foreground">
                      {new Date(c.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-foreground">
                      {t(MODE_LABEL_KEYS[c.mode] ?? "modeOther")}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {c.provider}/{c.model}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {c.costUsd == null ? t("costUnpriced") : formatCurrencyPrecise(c.costUsd, "USD")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
