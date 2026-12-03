"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, ChevronLeft, ChevronRight, LayoutGrid, List as ListIcon } from "lucide-react";
import { toast } from "sonner";
import { useCan } from "@/hooks/use-can";
import { Button } from "@/components/ui/button";
import { WeekView } from "@/components/calendario/week-view";
import { ListView } from "@/components/calendario/list-view";
import { NewAppointmentModal } from "@/components/calendario/new-appointment-modal";
import { AppointmentDetailSheet } from "@/components/calendario/appointment-detail-sheet";
import type { AppointmentRow } from "@/components/calendario/types";

function startOfWeek(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  // getDay(): 0=Sunday..6=Saturday — shift so Monday is day 0.
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}

export default function CalendarioPage() {
  const t = useTranslations("Calendario");
  const canWrite = useCan("send-messages");

  const [view, setView] = useState<"week" | "list">("week");
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewModal, setShowNewModal] = useState(false);
  const [selected, setSelected] = useState<AppointmentRow | null>(null);

  const rangeEnd = useMemo(() => {
    const end = new Date(weekStart);
    end.setDate(end.getDate() + 7);
    return end;
  }, [weekStart]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        from: weekStart.toISOString(),
        to: rangeEnd.toISOString(),
      });
      const res = await fetch(`/api/appointments?${params.toString()}`);
      if (!res.ok) {
        setAppointments([]);
        toast.error(t("loadError"));
        return;
      }
      const data = (await res.json()) as { appointments: AppointmentRow[] };
      setAppointments(data.appointments ?? []);
    } catch {
      toast.error(t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [weekStart, rangeEnd, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function shiftWeek(days: number) {
    const next = new Date(weekStart);
    next.setDate(next.getDate() + days);
    setWeekStart(next);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("pageTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("pageDesc")}</p>
        </div>
        {canWrite ? (
          <Button onClick={() => setShowNewModal(true)}>
            <Plus className="mr-1 h-4 w-4" />
            {t("newAppointmentButton")}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon-sm" onClick={() => shiftWeek(-7)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-medium text-foreground">
            {weekStart.toLocaleDateString()} – {new Date(rangeEnd.getTime() - 86_400_000).toLocaleDateString()}
          </span>
          <Button variant="outline" size="icon-sm" onClick={() => shiftWeek(7)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex gap-1 rounded-lg border border-border p-1">
          <Button
            variant={view === "week" ? "default" : "ghost"}
            size="sm"
            onClick={() => setView("week")}
          >
            <LayoutGrid className="mr-1 h-3.5 w-3.5" />
            {t("viewWeek")}
          </Button>
          <Button
            variant={view === "list" ? "default" : "ghost"}
            size="sm"
            onClick={() => setView("list")}
          >
            <ListIcon className="mr-1 h-3.5 w-3.5" />
            {t("viewList")}
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{t("loading")}</p>
      ) : view === "week" ? (
        <WeekView weekStart={weekStart} appointments={appointments} onSelect={setSelected} />
      ) : (
        <ListView appointments={appointments} onSelect={setSelected} />
      )}

      <NewAppointmentModal
        open={showNewModal}
        onClose={() => setShowNewModal(false)}
        onCreated={() => void load()}
      />
      <AppointmentDetailSheet
        appointment={selected}
        onClose={() => setSelected(null)}
        onChanged={() => void load()}
      />
    </div>
  );
}
