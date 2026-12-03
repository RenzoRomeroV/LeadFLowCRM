"use client";

import { useTranslations } from "next-intl";
import { AppointmentStatusBadge } from "./appointment-status-badge";
import type { AppointmentRow } from "./types";

interface ListViewProps {
  appointments: AppointmentRow[];
  onSelect: (appointment: AppointmentRow) => void;
}

export function ListView({ appointments, onSelect }: ListViewProps) {
  const t = useTranslations("Calendario");
  const sorted = [...appointments].sort((a, b) => a.start_at.localeCompare(b.start_at));

  if (sorted.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
        {t("noAppointments")}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {sorted.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => onSelect(a)}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 text-left hover:bg-muted/50"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{a.client_name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {new Date(a.start_at).toLocaleString()}
              {a.reason ? ` · ${a.reason}` : ""}
            </p>
          </div>
          <AppointmentStatusBadge appointment={a} />
        </button>
      ))}
    </div>
  );
}
