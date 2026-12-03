"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { AlertTriangle, Loader2, Pause, Play, Plus, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { templateForOffer, validateCampaignTemplate } from "@/lib/prospecting/template-params";
import { cn } from "@/lib/utils";
import { TabGuide } from "./tab-guide";
import { apiJson, type ProspectRow, type TemplateRow } from "./types";

interface Settings {
  interval_minutes: number;
  daily_limit: number;
  window_start: string;
  window_end: string;
  window_days: number[];
  paused_reason: string | null;
  last_quality: string | null;
}

interface Campaign {
  id: string;
  name: string;
  template_name: string;
  offer: "web" | "automation";
  status: "draft" | "running" | "paused" | "finished";
  counts: Record<string, number>;
}

const QUALITY_TONE: Record<string, string> = {
  GREEN: "text-emerald-600 dark:text-emerald-400",
  YELLOW: "text-amber-600 dark:text-amber-400",
  RED: "text-destructive",
};

function SettingsCard({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("Prospeccion.settings");
  const [s, setS] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setS(await apiJson<Settings>("/api/prospecting/settings"));
    } catch {
      setS(null);
    }
  }, []);

  useEffect(() => {
     
    void load();
  }, [load]);

  if (!s) return null;
  const quality = s.last_quality ?? "UNKNOWN";

  async function save() {
    if (!s) return;
    setSaving(true);
    try {
      await apiJson("/api/prospecting/settings", {
        method: "PUT",
        body: {
          interval_minutes: Number(s.interval_minutes),
          daily_limit: Number(s.daily_limit),
          window_start: s.window_start,
          window_end: s.window_end,
          window_days: s.window_days,
        },
      });
      toast.success(t("saved"));
    } catch {
      toast.error(t("error"));
    } finally {
      setSaving(false);
    }
  }

  async function resume() {
    if (!window.confirm(t("resumeConfirm", { quality: t(`qualities.${quality}`) }))) return;
    await apiJson("/api/prospecting/settings", { method: "PUT", body: { resume: true } });
    await load();
  }

  const toggleDay = (d: number) =>
    setS({ ...s, window_days: s.window_days.includes(d) ? s.window_days.filter((x) => x !== d) : [...s.window_days, d].sort() });

  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      {s.paused_reason && (
        <div className="flex flex-wrap items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">{t("pausedTitle")}</p>
            <p className="text-xs text-muted-foreground">{t(`pauseReasons.${s.paused_reason}`)}</p>
          </div>
          {isAdmin && (
            <Button type="button" size="sm" variant="outline" onClick={() => void resume()}>
              {t("resume")}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{t("title")}</h3>
        <span className={cn("text-xs font-medium", QUALITY_TONE[quality] ?? "text-muted-foreground")}>
          {t("quality", { quality: t(`qualities.${quality}`) })}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">{t("interval")}</Label>
          <Input type="number" min={3} max={60} value={s.interval_minutes} disabled={!isAdmin}
            onChange={(e) => setS({ ...s, interval_minutes: Number(e.target.value) })} />
        </div>
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">{t("dailyLimit")}</Label>
          <Input type="number" min={1} max={200} value={s.daily_limit} disabled={!isAdmin}
            onChange={(e) => setS({ ...s, daily_limit: Number(e.target.value) })} />
        </div>
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">{t("windowStart")}</Label>
          <Input type="time" value={s.window_start} disabled={!isAdmin} onChange={(e) => setS({ ...s, window_start: e.target.value })} />
        </div>
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">{t("windowEnd")}</Label>
          <Input type="time" value={s.window_end} disabled={!isAdmin} onChange={(e) => setS({ ...s, window_end: e.target.value })} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-muted-foreground">{t("days")}</span>
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <Button key={d} type="button" size="sm" variant={s.window_days.includes(d) ? "default" : "outline"}
            className="h-7 w-9 px-0" disabled={!isAdmin} onClick={() => toggleDay(d)}>
            {t(`dayNames.${d}`)}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t("rampHint")}</p>
      {isAdmin && (
        <Button type="button" size="sm" onClick={() => void save()} disabled={saving}>
          {saving && <Loader2 className="mr-1 size-3.5 animate-spin" />}
          {t("save")}
        </Button>
      )}
    </div>
  );
}

export function CampaignsTab({
  templates,
  prospects,
  isAdmin,
  onChanged,
}: {
  templates: TemplateRow[];
  prospects: ProspectRow[];
  isAdmin: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("Prospeccion");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [offer, setOffer] = useState<"web" | "automation">("automation");

  const load = useCallback(async () => {
    try {
      setCampaigns((await apiJson<{ campaigns: Campaign[] }>("/api/prospecting/campaigns")).campaigns);
    } catch {
      setCampaigns([]);
    }
  }, []);

  useEffect(() => {
     
    void load();
  }, [load]);

  const usable = templates.filter((tpl) => validateCampaignTemplate(tpl).ok);
  // The template that fits each offer ("Página web" says the business has no
  // website: never for the automation offer, whose businesses have one).
  const suggested = (o: "web" | "automation") => templateForOffer(usable, o)?.name ?? "";
  const templateMismatch = !!templateName && !!suggested(offer) && templateName !== suggested(offer);
  const errorText = (code: string) =>
    ["not_approved", "not_marketing", "needs_two_quick_replies", "too_many_variables", "template_not_found"].includes(code)
      ? t(`campaigns.errors.${code}`)
      : t("campaigns.errors.generic");

  async function create() {
    setBusy("create");
    try {
      await apiJson("/api/prospecting/campaigns", { method: "POST", body: { name: name.trim(), template_name: templateName, offer } });
      toast.success(t("campaigns.created"));
      setCreating(false);
      setName("");
      await load();
    } catch (err) {
      toast.error(errorText((err as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function act(id: string, action: "start" | "pause" | "finish") {
    setBusy(id);
    try {
      await apiJson(`/api/prospecting/campaigns/${id}`, { method: "PATCH", body: { action } });
      await load();
      onChanged();
    } catch (err) {
      toast.error(errorText((err as Error).message));
    } finally {
      setBusy(null);
    }
  }

  const waiting = (o: string) => prospects.filter((p) => p.route === "whatsapp" && p.offer === o && p.status === "approved").length;

  return (
    <div className="space-y-4">
      <TabGuide tab="campaigns" />
      <SettingsCard isAdmin={isAdmin} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{t("campaigns.desc")}</p>
        {isAdmin && !creating && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setTemplateName(suggested(offer));
              setCreating(true);
            }}
          >
            <Plus className="mr-1 size-3.5" /> {t("campaigns.create")}
          </Button>
        )}
      </div>

      {creating && (
        <div className="space-y-3 rounded-xl border border-border p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="mb-1 block text-xs text-muted-foreground">{t("campaigns.name")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("campaigns.namePlaceholder")} maxLength={80} />
            </div>
            <div>
              <Label className="mb-1 block text-xs text-muted-foreground">{t("campaigns.template")}</Label>
              <select value={templateName} onChange={(e) => setTemplateName(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm">
                <option value="">—</option>
                {usable.map((tpl) => (
                  <option key={tpl.name} value={tpl.name}>{tpl.name}</option>
                ))}
              </select>
            </div>
            <div>
              <Label className="mb-1 block text-xs text-muted-foreground">{t("campaigns.offer")}</Label>
              <select
                value={offer}
                onChange={(e) => {
                  const next = e.target.value as "web" | "automation";
                  setOffer(next);
                  setTemplateName(suggested(next));
                }}
                className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm">
                <option value="automation">{t("list.offers.automation")}</option>
                <option value="web">{t("list.offers.web")}</option>
              </select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{usable.length ? t("campaigns.templateHint") : t("campaigns.noTemplates")}</p>
          {templateMismatch && (
            <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
              {t("campaigns.templateMismatch", { template: templateName, offer: t(`list.offers.${offer}`), suggested: suggested(offer) })}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={() => void create()} disabled={busy !== null || name.trim().length < 2 || !templateName}>
              {busy === "create" && <Loader2 className="mr-1 size-3.5 animate-spin" />}
              {t("campaigns.createSubmit")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setCreating(false)}>✕</Button>
          </div>
        </div>
      )}

      {campaigns.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{t("campaigns.empty")}</p>
      ) : (
        <div className="space-y-2">
          {campaigns.map((c) => {
            const n = (k: string) => c.counts[k] ?? 0;
            const sent = n("sent") + n("replied") + n("interested") + n("not_interested");
            return (
              <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{c.name}</p>
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium",
                      c.status === "running" ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground")}>
                      {t(`campaigns.statuses.${c.status}`)}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{c.template_name} · {t(`list.offers.${c.offer}`)}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("campaigns.counts", { sent, replied: n("replied") + n("interested") + n("not_interested"), interested: n("interested"), no: n("not_interested") })}
                    {" · "}
                    {t("campaigns.waiting", { count: waiting(c.offer) })}
                  </p>
                </div>
                {isAdmin && c.status !== "finished" && (
                  <div className="flex gap-2">
                    {c.status === "running" ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => void act(c.id, "pause")} disabled={busy !== null}>
                        <Pause className="mr-1 size-3.5" /> {t("campaigns.pause")}
                      </Button>
                    ) : (
                      <Button type="button" size="sm" onClick={() => void act(c.id, "start")} disabled={busy !== null}>
                        <Play className="mr-1 size-3.5" /> {t("campaigns.start")}
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="ghost" onClick={() => void act(c.id, "finish")} disabled={busy !== null}>
                      <Square className="mr-1 size-3.5" /> {t("campaigns.finish")}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
