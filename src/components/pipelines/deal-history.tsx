"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Bot, Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { getDateLocale } from "@/i18n/date-locale";
import { actorName, undoTarget } from "@/lib/pipelines/stage-events";
import { Button } from "@/components/ui/button";
import type { Deal, DealStageEvent, PipelineStage, Profile } from "@/types";

interface DealHistoryProps {
  deal: Deal;
  stages: PipelineStage[];
  profiles: Profile[];
  /** Called after undo / unlock so the parent can reload the board. */
  onChanged: () => void;
}

export function DealHistory({ deal, stages, profiles, onChanged }: DealHistoryProps) {
  const t = useTranslations("Pipelines.history");
  const supabase = createClient();
  const dateLocale = getDateLocale(useLocale());
  const [events, setEvents] = useState<DealStageEvent[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("deal_stage_events")
      .select("*")
      .eq("deal_id", deal.id)
      .order("created_at", { ascending: false })
      .limit(50);
    setEvents((data ?? []) as DealStageEvent[]);
  }, [supabase, deal.id]);

  useEffect(() => {
    // Fetch on mount / deal change; setState happens after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, deal.stage_id]);

  const stageName = (id: string | null) =>
    stages.find((s) => s.id === id)?.name ?? t("unknownStage");

  const actorLabel = (e: DealStageEvent) => {
    if (e.actor === "ai") return t("actorBot");
    if (e.actor === "system") return t("actorSystem");
    return actorName(e, profiles) ?? t("actorPerson");
  };

  const target = undoTarget(events, deal);

  async function run(
    update: Partial<Deal>,
    okKey: "toastUndone" | "toastUnlocked",
    failKey: "toastUndoFailed" | "toastUnlockFailed",
  ) {
    setBusy(true);
    const { error } = await supabase.from("deals").update(update).eq("id", deal.id);
    setBusy(false);
    if (error) {
      toast.error(t(failKey));
      return;
    }
    toast.success(t(okKey));
    onChanged();
  }

  if (events.length === 0 && !deal.ai_stage_locked) return null;

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/50 p-3">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {t("title")}
      </p>

      {deal.ai_stage_locked && (
        <div className="space-y-2 rounded-md bg-amber-500/10 p-2 text-xs text-amber-300">
          <p>{t("locked")}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run({ ai_stage_locked: false }, "toastUnlocked", "toastUnlockFailed")}
          >
            {t("unlock")}
          </Button>
        </div>
      )}

      {target && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => run({ stage_id: target }, "toastUndone", "toastUndoFailed")}
        >
          {busy ? (
            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
          ) : (
            <Undo2 className="mr-1 h-3 w-3" />
          )}
          {t("undo")}
        </Button>
      )}

      <ul className="space-y-2">
        {events.map((e) => (
          <li key={e.id} className="text-xs">
            <div className="flex flex-wrap items-center gap-1 text-foreground">
              {e.actor !== "user" && <Bot className="h-3 w-3 text-primary" aria-hidden />}
              <span className="font-medium">{actorLabel(e)}</span>
              <span className="text-muted-foreground">
                {e.from_stage_id
                  ? t("moved", { from: stageName(e.from_stage_id), to: stageName(e.to_stage_id) })
                  : t("created", { to: stageName(e.to_stage_id) })}
              </span>
            </div>
            {e.reason && <p className="text-muted-foreground">{e.reason}</p>}
            <p className="text-[11px] text-muted-foreground">
              {formatDistanceToNow(new Date(e.created_at), {
                addSuffix: true,
                locale: dateLocale,
              })}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
