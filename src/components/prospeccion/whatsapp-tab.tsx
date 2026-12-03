"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Check, Download, Loader2, PhoneForwarded, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { buildProspectSendParams, renderTemplateBody, templateForOffer } from "@/lib/prospecting/template-params";
import { cn } from "@/lib/utils";
import { ProspectError, ProspectInfo } from "./prospect-info";
import { TabGuide } from "./tab-guide";
import { PAGE_SIZE, apiJson, districtOptions, type ProspectRow, type TemplateRow } from "./types";

type Filter = "pending" | "approved" | "contacted" | "all";
const FILTER_STATUSES: Record<Filter, string[] | null> = {
  pending: ["new"],
  approved: ["approved", "queued"],
  contacted: ["sent", "replied", "interested", "not_interested", "failed"],
  all: null,
};
type Action = "approve" | "discard" | "to_calls" | "set_offer";

/** The API accepts up to 200 ids per bulk action. */
const BULK_CHUNK = 200;

function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  // Business names come from Google: never let Excel run them as formulas.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function WhatsappTab({
  prospects,
  templates,
  loading,
  canAct,
  onChanged,
}: {
  prospects: ProspectRow[];
  templates: TemplateRow[];
  loading: boolean;
  canAct: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("Prospeccion");
  const [filter, setFilter] = useState<Filter>("pending");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState("");
  const [districtFilter, setDistrictFilter] = useState("");
  const [showCount, setShowCount] = useState(PAGE_SIZE);

  const districts = useMemo(() => districtOptions(prospects), [prospects]);
  const rows = useMemo(() => {
    const allowed = FILTER_STATUSES[filter];
    return prospects
      .filter((p) => p.status !== "existing_contact" && p.status !== "opted_out")
      .filter((p) => !allowed || allowed.includes(p.status))
      .filter((p) => !districtFilter || p.ubigeo === districtFilter);
  }, [prospects, filter, districtFilter]);
  const visible = rows.slice(0, showCount);
  const showMore = Math.min(PAGE_SIZE, rows.length - visible.length);

  // "" = each business with the template of its offer; "none" = no preview.
  const fixedTemplate = templates.find((tpl) => tpl.name === previewTemplate) ?? null;

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function act(action: Action, offer?: "web" | "automation") {
    const ids = [...selected].filter((id) => rows.some((r) => r.id === id));
    if (!ids.length) return;
    setBusy(true);
    try {
      let updated = 0;
      for (let i = 0; i < ids.length; i += BULK_CHUNK) {
        const res = await apiJson<{ updated: number }>("/api/prospecting/prospects", {
          method: "PATCH",
          body: { ids: ids.slice(i, i + BULK_CHUNK), action, offer },
        });
        updated += res.updated;
      }
      toast.success(t("list.updated", { count: updated }));
      setSelected(new Set());
      onChanged();
    } catch {
      toast.error(t("list.error"));
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const header = ["nombre", "rubro", "distrito", "telefono", "web", "calificacion", "resenas", "direccion", "oferta", "estado", "google_maps"];
    const lines = rows.map((p) =>
      [p.name, p.rubro ?? p.category, p.district, p.phone_e164, p.website, p.rating, p.reviews_count, p.address, p.offer, p.status, p.google_maps_url]
        .map(csvCell)
        .join(","),
    );
    const blob = new Blob(["﻿" + [header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `captador-whatsapp-${filter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** The message this business would get, or why it can't get this template. */
  function preview(p: ProspectRow): { template: string; text: string | null } | null {
    if (previewTemplate === "none") return null;
    const template = fixedTemplate ?? templateForOffer(templates, p.offer);
    if (!template) return null;
    const params = buildProspectSendParams(template, { id: p.id, name: p.name, rating: p.rating == null ? null : Number(p.rating) });
    return { template: template.name, text: params ? renderTemplateBody(template.body_text, params.body) : null };
  }

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div className="space-y-3">
      <TabGuide tab="whatsapp" />
      <p className="text-sm text-muted-foreground">{t("whatsapp.desc")}</p>

      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(FILTER_STATUSES) as Filter[]).map((f) => (
          <Button
            key={f}
            type="button"
            size="sm"
            variant={filter === f ? "default" : "outline"}
            onClick={() => {
              setFilter(f);
              setShowCount(PAGE_SIZE);
            }}
          >
            {t(`list.filters.${f}`)}
          </Button>
        ))}
        {districts.length > 0 && (
          <select
            aria-label={t("list.districtFilter")}
            value={districtFilter}
            onChange={(e) => {
              setDistrictFilter(e.target.value);
              setShowCount(PAGE_SIZE);
            }}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value="">{t("list.allDistrictsFilter")}</option>
            {districts.map((d) => (
              <option key={d.ubigeo} value={d.ubigeo}>
                {d.district}
              </option>
            ))}
          </select>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            aria-label={t("whatsapp.previewWith")}
            value={previewTemplate}
            onChange={(e) => setPreviewTemplate(e.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value="">{t("whatsapp.previewAuto")}</option>
            <option value="none">{t("whatsapp.previewNone")}</option>
            {templates.map((tpl) => (
              <option key={tpl.name} value={tpl.name}>
                {t("whatsapp.previewWith")}: {tpl.name}
              </option>
            ))}
          </select>
          <Button type="button" size="sm" variant="outline" onClick={exportCsv} disabled={!rows.length}>
            <Download className="mr-1 size-3.5" /> {t("whatsapp.exportCsv")}
          </Button>
        </div>
      </div>

      {canAct && selected.size > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2 shadow-sm">
          <span className="text-xs text-muted-foreground">{t("list.selected", { count: selected.size })}</span>
          <Button type="button" size="sm" onClick={() => void act("approve")} disabled={busy} title={t("whatsapp.help.approve")}>
            {busy ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Check className="mr-1 size-3.5" />}
            {t("whatsapp.approve")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void act("discard")} disabled={busy} title={t("whatsapp.help.discard")}>
            <X className="mr-1 size-3.5" /> {t("whatsapp.discard")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void act("to_calls")} disabled={busy} title={t("whatsapp.help.toCalls")}>
            <PhoneForwarded className="mr-1 size-3.5" /> {t("whatsapp.toCalls")}
          </Button>
          {(["web", "automation"] as const).map((offer) => (
            <Button
              key={offer}
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void act("set_offer", offer)}
              disabled={busy}
              title={t("whatsapp.help.setOffer")}
            >
              {t("whatsapp.setOffer", { offer: t(`list.offers.${offer}`) })}
            </Button>
          ))}
          <p className="w-full text-[11px] text-muted-foreground">{t("whatsapp.help.approve")}</p>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{t("list.empty")}</p>
      ) : (
        <div className="space-y-3">
          {canAct && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
              />
              {t("list.selectAll")} · {t("list.count", { count: rows.length })}
            </label>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            {visible.map((p) => {
              const msg = preview(p);
              const isSelected = selected.has(p.id);
              return (
                <div
                  key={p.id}
                  className={cn(
                    "flex gap-3 rounded-xl border p-3 transition-colors",
                    isSelected ? "border-primary bg-primary/5" : "border-border",
                  )}
                >
                  {canAct && (
                    <input
                      type="checkbox"
                      aria-label={p.name}
                      className="mt-1 size-4 shrink-0 accent-primary"
                      checked={isSelected}
                      onChange={() => toggle(p.id)}
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <ProspectInfo p={p} />
                    <ProspectError error={p.error} />
                    {msg && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-medium text-muted-foreground">
                          {t("whatsapp.messageTitle", { template: msg.template })}
                        </p>
                        {msg.text ? (
                          <p className="whitespace-pre-wrap rounded-lg rounded-tl-none bg-emerald-500/10 px-3 py-2 text-xs text-foreground">
                            {msg.text}
                          </p>
                        ) : (
                          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                            {t("whatsapp.previewNoRating")}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {showMore > 0 && (
            <div className="text-center">
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowCount((n) => n + PAGE_SIZE)}>
                {t("list.showMore", { count: showMore })}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
