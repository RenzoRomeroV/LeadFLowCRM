"use client";

import { useTranslations } from "next-intl";
import { ExternalLink, Globe, MapPin, Phone, Star } from "lucide-react";

import { cn } from "@/lib/utils";
import type { ProspectRow } from "./types";

const STATUS_TONE: Record<string, string> = {
  approved: "bg-primary/10 text-primary",
  queued: "bg-primary/10 text-primary",
  sent: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  replied: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  interested: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  not_interested: "bg-muted text-muted-foreground",
  opted_out: "bg-muted text-muted-foreground",
  failed: "bg-destructive/10 text-destructive",
  discarded: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status }: { status: string }) {
  const t = useTranslations("Prospeccion.list");
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_TONE[status] ?? "bg-muted text-foreground")}>
      {t(`statuses.${status}`)}
    </span>
  );
}

const KNOWN_ERRORS = ["duplicate_phone", "no_phone", "out_of_area", "missing_rating", "missing_data", "missing_conversation"];

/** A prospect's error: known codes in words, Meta's own text otherwise. */
export function ProspectError({ error }: { error: string | null }) {
  const t = useTranslations("Prospeccion.list");
  if (!error) return null;
  return (
    <p className="text-xs text-destructive">{KNOWN_ERRORS.includes(error) ? t(`errors.${error}`) : error}</p>
  );
}

/** What Google knows about a business, compact. */
export function ProspectInfo({ p }: { p: ProspectRow }) {
  const t = useTranslations("Prospeccion.list");
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <p className="truncate text-sm font-semibold text-foreground">{p.name}</p>
        <StatusBadge status={p.status} />
        <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
          {t(`offers.${p.offer}`)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {p.category && <span>{p.category}</span>}
        {p.district && (
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3" aria-hidden /> {p.district}
          </span>
        )}
        {p.phone_raw && (
          <span className="inline-flex items-center gap-1">
            <Phone className="size-3" aria-hidden /> {p.phone_raw}
            {p.phone_kind !== "none" && <span className="text-[11px]">({t(`phoneKinds.${p.phone_kind}`)})</span>}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <Star className="size-3" aria-hidden />
          {p.rating != null ? t("rating", { rating: Number(p.rating).toFixed(1), count: p.reviews_count ?? 0 }) : t("noRating")}
        </span>
        {p.website ? (
          <a href={p.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
            <Globe className="size-3" aria-hidden /> {t("hasWebsite")}
          </a>
        ) : (
          <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
            <Globe className="size-3" aria-hidden /> {t("noWebsite")}
          </span>
        )}
        {p.google_maps_url && (
          <a href={p.google_maps_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
            <ExternalLink className="size-3" aria-hidden /> {t("openMaps")}
          </a>
        )}
      </div>
      {p.address && <p className="truncate text-xs text-muted-foreground">{p.address}</p>}
    </div>
  );
}
