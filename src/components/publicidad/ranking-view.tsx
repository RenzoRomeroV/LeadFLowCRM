"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Trophy } from "lucide-react";

import { BarChart } from "@/components/tremor/bar-chart";
import { formatCompactNumber, formatCurrencyPrecise } from "@/lib/currency";
import { periodRange, type Channel, type ChannelTotal, type RankingItem, type RankingPeriod } from "@/lib/publicidad/ranking";

const PERIODS: RankingPeriod[] = ["month", "lastMonth", "days90", "all"];
const MEDALS = ["🥇", "🥈", "🥉"];

type Level = "gold" | "silver" | "bronze";
const LEVELS: Level[] = ["gold", "silver", "bronze"];
/** Like a real podium: 2nd on the left, the winner in the middle, 3rd on the right. */
const PODIUM_ORDER = [1, 0, 2];
const LEVEL_STYLE: Record<Level, { trophy: string; step: string; height: string }> = {
  gold: { trophy: "text-amber-400 drop-shadow-[0_2px_6px_rgba(251,191,36,0.5)]", step: "from-amber-400 to-amber-600", height: "h-28" },
  silver: { trophy: "text-slate-300 drop-shadow-[0_2px_6px_rgba(203,213,225,0.4)]", step: "from-slate-300 to-slate-500", height: "h-20" },
  bronze: { trophy: "text-orange-500 drop-shadow-[0_2px_6px_rgba(249,115,22,0.4)]", step: "from-orange-400 to-orange-700", height: "h-14" },
};

function itemName(item: RankingItem): string {
  return item.label || item.headline || item.adId;
}

export function RankingView() {
  const t = useTranslations("Publicidad.ranking");
  const locale = useLocale();
  const [period, setPeriod] = useState<RankingPeriod>("month");
  const [data, setData] = useState<{ items: RankingItem[]; byChannel: ChannelTotal[] } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const range = periodRange(period);
    const query = new URLSearchParams(range as Record<string, string>).toString();
    fetch(`/api/publicidad/ranking?${query}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { items: RankingItem[]; byChannel: ChannelTotal[] };
        if (!cancelled) {
          setData(json);
          setError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [period]);

  const date = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleDateString(locale === "en" ? "en-US" : "es-PE", {
          timeZone: "America/Lima",
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "—";

  const channelBadges = (channels: Partial<Record<Channel, number>>) => (
    <span className="flex flex-wrap gap-1">
      {(Object.entries(channels) as [Channel, number][]).map(([c, n]) => (
        <span key={c} className="whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
          {t(`channels.${c}`)} · {n}
        </span>
      ))}
    </span>
  );

  const leadsLabel = t("leads");
  const wonLabel = t("won");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("title")}</h2>
          <p className="text-xs text-muted-foreground">{t("desc")}</p>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("periodLabel")}>
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setData(null);
                setPeriod(p);
              }}
              aria-pressed={period === p}
              className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors ${
                period === p
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-muted-foreground hover:bg-muted"
              }`}
            >
              {t(`periods.${p}`)}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className="py-10 text-center text-sm text-red-500">{t("loadError")}</p>
      ) : !data ? (
        <div className="flex justify-center py-10">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : data.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <Trophy className="size-8 text-muted-foreground opacity-40" />
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
          <p className="max-w-sm text-xs text-muted-foreground">{t("emptyHint")}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 items-end gap-2 sm:gap-4">
            {PODIUM_ORDER.map((place) => {
              const item = data.items.slice(0, 3)[place];
              const level = LEVELS[place]!;
              const style = LEVEL_STYLE[level];
              return (
                <div key={place} className="flex flex-col items-center text-center">
                  {item ? (
                    <div className="mb-2 flex w-full flex-col items-center gap-1 px-1">
                      <Trophy
                        className={`${place === 0 ? "size-14" : "size-10"} ${style.trophy}`}
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {t(`levels.${level}`)}
                      </span>
                      <p className="line-clamp-2 text-xs font-semibold text-foreground sm:text-sm">{itemName(item)}</p>
                      <p className="text-xs sm:text-sm">
                        <span className="font-semibold text-emerald-500">{t("salesCount", { count: item.wonCount })}</span>
                        <span className="text-muted-foreground"> · {t("leadsCount", { count: item.leadsCount })}</span>
                      </p>
                      <div className="hidden justify-center sm:flex">{channelBadges(item.channels)}</div>
                      <p className="text-[11px] text-muted-foreground">
                        {t("lastLead")}: {date(item.lastLeadAt)}
                      </p>
                    </div>
                  ) : null}
                  <div
                    className={`flex w-full items-start justify-center rounded-t-lg bg-gradient-to-b pt-2 text-3xl font-black text-white/90 shadow-inner ${style.step} ${style.height} ${item ? "" : "opacity-25"}`}
                  >
                    {place + 1}
                  </div>
                </div>
              );
            })}
          </div>

          {data.byChannel.length > 0 ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-foreground">{t("chartTitle")}</h3>
              <BarChart
                data={data.byChannel.map((c) => ({ channel: t(`channels.${c.channel}`), [leadsLabel]: c.leads, [wonLabel]: c.won }))}
                index="channel"
                categories={[leadsLabel, wonLabel]}
                colors={["blue", "emerald"]}
                valueFormatter={(v) => formatCompactNumber(v)}
                className="h-56"
              />
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">{t("colPost")}</th>
                  <th className="px-3 py-2 font-medium">{t("colChannels")}</th>
                  <th className="px-3 py-2 font-medium">{leadsLabel}</th>
                  <th className="px-3 py-2 font-medium">{t("colInterested")}</th>
                  <th className="px-3 py-2 font-medium">{wonLabel}</th>
                  <th className="px-3 py-2 font-medium">{t("colSpend")}</th>
                  <th className="px-3 py-2 font-medium">{t("colCpaSale")}</th>
                  <th className="px-3 py-2 font-medium">{t("firstLead")}</th>
                  <th className="px-3 py-2 font-medium">{t("lastLead")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.items.map((item) => (
                  <tr key={item.adId} className="hover:bg-muted/30">
                    <td className="px-3 py-2.5 text-muted-foreground">{MEDALS[item.rank - 1] ?? item.rank}</td>
                    <td className="min-w-56 max-w-72 px-3 py-2.5 font-medium text-foreground">
                      <span className="line-clamp-2">{itemName(item)}</span>
                    </td>
                    <td className="min-w-48 px-3 py-2.5">{channelBadges(item.channels)}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{item.leadsCount}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{item.interestedCount}</td>
                    <td className="px-3 py-2.5 font-medium text-emerald-500">{item.wonCount}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{item.spend > 0 ? formatCurrencyPrecise(item.spend, "PEN") : "—"}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {item.cpaPerSale == null ? "—" : formatCurrencyPrecise(item.cpaPerSale, "PEN")}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{date(item.firstLeadAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{date(item.lastLeadAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{t("footnote")}</p>
        </>
      )}
    </div>
  );
}
