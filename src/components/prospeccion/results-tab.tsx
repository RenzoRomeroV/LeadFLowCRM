"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";

import { Skeleton } from "@/components/dashboard/skeleton";
import { districtStats } from "@/lib/prospecting/district-stats";
import { summarizeResults } from "@/lib/prospecting/results";
import { cn } from "@/lib/utils";
import type { MapMetric } from "./district-map";
import { TabGuide } from "./tab-guide";
import type { ProspectRow } from "./types";

// Leaflet touches `window`: client-only.
const DistrictMap = dynamic(() => import('./district-map'), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full rounded-lg" />,
});

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ResultsTab({ prospects }: { prospects: ProspectRow[] }) {
  const t = useTranslations("Prospeccion.results");
  const [metric, setMetric] = useState<MapMetric>("found");
  const r = useMemo(() => summarizeResults(prospects), [prospects]);
  const byDistrict = useMemo(() => districtStats(prospects), [prospects]);
  // "Interesados" lists only the districts that have some.
  const ranked = useMemo(
    () => byDistrict.filter((d) => metric === "found" || d.interested > 0).sort((a, b) => b[metric] - a[metric] || b.found - a.found),
    [byDistrict, metric],
  );
  const bar = metric === "interested" ? "bg-emerald-500" : "bg-primary";
  const replyRate = r.sent ? `${Math.round((r.replied / r.sent) * 100)} %` : "—";
  const maxMetric = Math.max(1, ...ranked.map((d) => d[metric]));

  return (
    <div className="space-y-6">
      <TabGuide tab="results" />

      <section className="space-y-3 rounded-xl border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">{t("map.title")}</h2>
          <div className="flex rounded-lg border border-border p-0.5">
            {(["found", "interested"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMetric(m)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs",
                  metric !== m
                    ? "text-muted-foreground hover:text-foreground"
                    : m === "interested"
                      ? "bg-emerald-600 text-white"
                      : "bg-primary text-primary-foreground",
                )}
              >
                {t(`map.${m}`)}
              </button>
            ))}
          </div>
        </div>
        {byDistrict.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("map.empty")}</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="h-[380px]">
              <DistrictMap stats={byDistrict} metric={metric} />
            </div>
            <div className="min-w-0">
              <p className="mb-2 text-xs font-medium text-muted-foreground">{t("map.listTitle")}</p>
              {ranked.length === 0 && (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  {t("map.noInterested")}
                </p>
              )}
              <ul className="max-h-[350px] space-y-1.5 overflow-y-auto scrollbar-none">
                {ranked.map((d) => (
                  <li key={d.ubigeo} className="text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-foreground">
                        {d.district}
                        {d.lat === null && <span className="ml-1 text-[11px] text-muted-foreground">({t("map.noLocation")})</span>}
                      </span>
                      <span className="shrink-0 tabular-nums font-semibold text-foreground">{d[metric]}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className={cn("h-full rounded-full", bar)} style={{ width: `${Math.round((d[metric] / maxMetric) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t("title")}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t("sent")} value={r.sent} />
          <Stat label={t("replied")} value={r.replied} hint={`${t("replyRate")}: ${replyRate}`} />
          <Stat label={t("interested")} value={r.interested} />
          <Stat label={t("notInterested")} value={r.notInterested} />
          <Stat label={t("pendingApproval")} value={r.pendingApproval} />
          <Stat label={t("approved")} value={r.approved} />
          <Stat label={t("failed")} value={r.failed} />
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t("callsTitle")}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat label={t("calls.pending")} value={r.calls.pending} />
          <Stat label={t("calls.noAnswer")} value={r.calls.noAnswer} />
          <Stat label={t("calls.callBack")} value={r.calls.callBack} />
          <Stat label={t("calls.interested")} value={r.calls.interested} />
          <Stat label={t("calls.notInterested")} value={r.calls.notInterested} />
        </div>
      </section>
    </div>
  );
}
