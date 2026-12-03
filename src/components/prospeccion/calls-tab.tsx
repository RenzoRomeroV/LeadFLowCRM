"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Loader2, MessageCircle } from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ProspectInfo } from "./prospect-info";
import { TabGuide } from "./tab-guide";
import { PAGE_SIZE, apiJson, districtOptions, type ProspectRow } from "./types";

type Filter = "pending" | "callBack" | "done" | "all";
type Outcome = "no_answer" | "interested" | "not_interested" | "call_back";
const OUTCOMES: Outcome[] = ["no_answer", "interested", "not_interested", "call_back"];

function matches(p: ProspectRow, f: Filter): boolean {
  if (p.status === "existing_contact" || p.status === "opted_out" || p.status === "discarded") return false;
  if (f === "pending") return !p.call_status || p.call_status === "pending" || p.call_status === "no_answer";
  if (f === "callBack") return p.call_status === "call_back";
  if (f === "done") return p.call_status === "interested" || p.call_status === "not_interested";
  return true;
}

function CallCard({ p, canAct, onSaved }: { p: ProspectRow; canAct: boolean; onSaved: () => void }) {
  const t = useTranslations("Prospeccion.calls");
  const { profile } = useAuth();
  const [notes, setNotes] = useState(p.call_notes ?? "");
  const [callBackAt, setCallBackAt] = useState("");
  const [saving, setSaving] = useState<Outcome | null>(null);
  const [showCallBack, setShowCallBack] = useState(false);
  const [moving, setMoving] = useState(false);

  async function save(outcome: Outcome) {
    if (outcome === "call_back" && !callBackAt) {
      setShowCallBack(true);
      return;
    }
    setSaving(outcome);
    try {
      await apiJson(`/api/prospecting/prospects/${p.id}/call`, {
        method: "POST",
        body: {
          outcome,
          notes: notes.trim() || undefined,
          callBackAt: outcome === "call_back" ? new Date(callBackAt).toISOString() : undefined,
        },
      });
      toast.success(outcome === "interested" ? t("interestedSaved") : t("saved"));
      onSaved();
    } catch {
      toast.error(t("error"));
    } finally {
      setSaving(null);
    }
  }

  // A mobile can get the WhatsApp message instead of a call.
  async function toWhatsapp() {
    setMoving(true);
    try {
      await apiJson("/api/prospecting/prospects", { method: "PATCH", body: { ids: [p.id], action: "to_whatsapp" } });
      toast.success(t("movedToWhatsapp"));
      onSaved();
    } catch {
      toast.error(t("error"));
    } finally {
      setMoving(false);
    }
  }

  const agent = (profile as { full_name?: string | null } | null)?.full_name?.split(" ")[0] || "…";

  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <ProspectInfo p={p} />
      {p.opening_hours_text && <p className="text-xs text-muted-foreground">{p.opening_hours_text}</p>}
      <div className="rounded-lg bg-muted p-2.5">
        <p className="text-[11px] font-medium text-muted-foreground">{t("scriptTitle")}</p>
        <p className="mt-1 text-xs text-foreground">{t(`script.${p.offer}`, { agent, name: p.name })}</p>
      </div>
      {p.called_at && (
        <p className="text-[11px] text-muted-foreground">
          {t("lastCall", { date: new Date(p.called_at).toLocaleString() })}
          {p.call_back_at ? ` · ${t("callBackAt")} ${new Date(p.call_back_at).toLocaleString()}` : ""}
        </p>
      )}
      {canAct && (
        <>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("notesPlaceholder")}
            aria-label={t("notes")}
            className="min-h-14 text-sm"
            maxLength={1000}
          />
          {showCallBack && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{t("callBackAt")}</span>
              <Input type="datetime-local" value={callBackAt} onChange={(e) => setCallBackAt(e.target.value)} className="h-8 w-auto" />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {OUTCOMES.map((o) => (
              <Button
                key={o}
                type="button"
                size="sm"
                variant={o === "interested" ? "default" : "outline"}
                onClick={() => void save(o)}
                disabled={saving !== null}
              >
                {saving === o && <Loader2 className="mr-1 size-3.5 animate-spin" />}
                {t(`outcomes.${o}`)}
              </Button>
            ))}
            {p.phone_kind === "mobile" && !p.called_at && (
              <Button type="button" size="sm" variant="ghost" onClick={() => void toWhatsapp()} disabled={moving || saving !== null}>
                {moving ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <MessageCircle className="mr-1 size-3.5" />}
                {t("toWhatsapp")}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function CallsTab({
  prospects,
  loading,
  canAct,
  onChanged,
}: {
  prospects: ProspectRow[];
  loading: boolean;
  canAct: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("Prospeccion");
  const [filter, setFilter] = useState<Filter>("pending");
  const [districtFilter, setDistrictFilter] = useState("");
  const [showCount, setShowCount] = useState(PAGE_SIZE);
  const districts = useMemo(() => districtOptions(prospects), [prospects]);
  const rows = useMemo(
    () => prospects.filter((p) => matches(p, filter)).filter((p) => !districtFilter || p.ubigeo === districtFilter),
    [prospects, filter, districtFilter],
  );
  const visible = rows.slice(0, showCount);
  const showMore = Math.min(PAGE_SIZE, rows.length - visible.length);

  return (
    <div className="space-y-3">
      <TabGuide tab="calls" />
      <p className="text-sm text-muted-foreground">{t("calls.desc")}</p>
      <div className="flex flex-wrap items-center gap-2">
        {(["pending", "callBack", "done", "all"] as Filter[]).map((f) => (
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
            {t(`calls.filters.${f}`)}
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
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">{t("loading")}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{t("list.empty")}</p>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            {visible.map((p) => (
              <CallCard key={p.id} p={p} canAct={canAct} onSaved={onChanged} />
            ))}
          </div>
          {showMore > 0 && (
            <div className="text-center">
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowCount((n) => n + PAGE_SIZE)}>
                {t("list.showMore", { count: showMore })}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
