"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Megaphone, Trophy } from "lucide-react";
import { BarChart } from "@/components/tremor/bar-chart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCan } from "@/hooks/use-can";
import { formatCompactNumber, formatCurrencyPrecise } from "@/lib/currency";

interface AdPerformance {
  adId: string;
  headline: string | null;
  label: string | null;
  leadsCount: number;
  interestedCount: number;
  staleCount: number;
  wonCount: number;
  lostCount: number;
  spend: number;
  cpaPerLead: number | null;
  cpaPerSale: number | null;
}

function displayName(ad: AdPerformance): string {
  return ad.label || ad.headline || ad.adId;
}

function cpaCell(value: number | null): string {
  return value == null ? "—" : formatCurrencyPrecise(value, "PEN");
}

export function AdPerformanceView() {
  const t = useTranslations("Publicidad.performance");
  const canEditSpend = useCan("edit-settings");

  const [ads, setAds] = useState<AdPerformance[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [spendInputs, setSpendInputs] = useState<Record<string, string>>({});
  const [savingAdId, setSavingAdId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/publicidad/performance");
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) {
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as { ads: AdPerformance[] };
      setAds(data.ads ?? []);
      setSpendInputs(Object.fromEntries((data.ads ?? []).map((a) => [a.adId, String(a.spend)])));
    } catch {
      toast.error(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSpend(adId: string) {
    const amount = Number(spendInputs[adId]);
    if (!(amount >= 0)) {
      toast.error(t("spendInvalid"));
      return;
    }
    setSavingAdId(adId);
    try {
      const res = await fetch("/api/publicidad/ad-spend", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ad_id: adId, amount }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || t("saveFailed"));
        return;
      }
      toast.success(t("spendSaved"));
      void load();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSavingAdId(null);
    }
  }

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-24 text-center">
        <p className="text-sm text-muted-foreground">{t("forbidden")}</p>
      </div>
    );
  }

  if (loading) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t("loading")}</p>;
  }

  if (ads.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
        <Megaphone className="size-8 text-muted-foreground opacity-40" />
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
        <p className="max-w-sm text-xs text-muted-foreground">{t("emptyHint")}</p>
      </div>
    );
  }

  const leadsLabel = t("colLeads");
  const longestName = Math.max(0, ...ads.map((a) => displayName(a).length));
  const categoryAxisWidth = Math.min(220, Math.max(90, longestName * 7 + 16));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-2 text-sm font-semibold text-foreground">{t("chartTitle")}</h2>
        <BarChart
          data={ads.map((a) => ({ ad: displayName(a), [leadsLabel]: a.leadsCount }))}
          index="ad"
          categories={[leadsLabel]}
          colors={["blue"]}
          layout="vertical"
          valueFormatter={(v) => formatCompactNumber(v)}
          showLegend={false}
          yAxisWidth={categoryAxisWidth}
          style={{ height: Math.max(ads.length * 44, 120) }}
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">{t("colAd")}</th>
              <th className="px-4 py-2 font-medium">{t("colLeads")}</th>
              <th className="px-4 py-2 font-medium">{t("colInterested")}</th>
              <th className="px-4 py-2 font-medium">{t("colStale")}</th>
              <th className="px-4 py-2 font-medium">{t("colWon")}</th>
              <th className="px-4 py-2 font-medium">{t("colLost")}</th>
              <th className="px-4 py-2 font-medium">{t("colSpend")}</th>
              <th className="px-4 py-2 font-medium">{t("colCpaLead")}</th>
              <th className="px-4 py-2 font-medium">{t("colCpaSale")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ads.map((a, i) => (
              <tr key={a.adId} className="hover:bg-muted/30">
                <td className="px-4 py-3 font-medium text-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    {i === 0 && a.leadsCount > 0 && <Trophy className="size-3.5 text-amber-400" />}
                    {displayName(a)}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted-foreground">{a.leadsCount}</td>
                <td className="px-4 py-3 text-muted-foreground">{a.interestedCount}</td>
                <td className="px-4 py-3 text-muted-foreground">{a.staleCount}</td>
                <td className="px-4 py-3 text-emerald-400">{a.wonCount}</td>
                <td className="px-4 py-3 text-red-400">{a.lostCount}</td>
                <td className="px-4 py-3">
                  {canEditSpend ? (
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={spendInputs[a.adId] ?? ""}
                        onChange={(e) => setSpendInputs((prev) => ({ ...prev, [a.adId]: e.target.value }))}
                        className="w-24"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={savingAdId === a.adId || Number(spendInputs[a.adId]) === a.spend}
                        onClick={() => saveSpend(a.adId)}
                      >
                        {t("save")}
                      </Button>
                    </div>
                  ) : (
                    formatCurrencyPrecise(a.spend, "PEN")
                  )}
                </td>
                <td className="px-4 py-3 text-muted-foreground">{cpaCell(a.cpaPerLead)}</td>
                <td className="px-4 py-3 text-muted-foreground">{cpaCell(a.cpaPerSale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
