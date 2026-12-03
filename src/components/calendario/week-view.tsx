"use client";

import { useTranslations } from "next-intl";
import { AppointmentStatusBadge } from "./appointment-status-badge";
import type { AppointmentRow } from "./types";

interface WeekViewProps {
  /** Monday of the displayed week. */
  weekStart: Date;
  appointments: AppointmentRow[];
  onSelect: (appointment: AppointmentRow) => void;
}

const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export function WeekView({ weekStart, appointments, onSelect }: WeekViewProps) {
  const t = useTranslations("Calendario");

  const days = DAY_KEYS.map((key, i) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + i);
    return { key, date };
  });

  function appointmentsForDay(date: Date) {
    const dayStart = new Date(date);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    return appointments
      .filter((a) => {
        const start = new Date(a.start_at);
        return start >= dayStart && start < dayEnd;
      })
      .sort((a, b) => a.start_at.localeCompare(b.start_at));
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
      {days.map(({ key, date }) => {
        const isToday = date.getTime() === today.getTime();
        const dayAppointments = appointmentsForDay(date);
        return (
          <div key={key} className="min-h-[160px] rounded-xl border border-border bg-card p-2">
            <div
              className={
                isToday
                  ? "mb-2 rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary"
                  : "mb-2 px-2 py-1 text-xs font-semibold text-muted-foreground"
              }
            >
              {t(`weekday.${key}`)} {date.getDate()}
            </div>
            <div className="space-y-1.5">
              {dayAppointments.length === 0 ? (
                <p className="px-2 text-[11px] text-muted-foreground">{t("noAppointments")}</p>
              ) : (
                dayAppointments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onSelect(a)}
                    className="block w-full rounded-lg border border-border bg-muted/50 p-2 text-left hover:bg-muted"
                  >
                    <p className="truncate text-xs font-medium text-foreground">
                      {new Date(a.start_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{" "}
                      {a.client_name}
                    </p>
                    <AppointmentStatusBadge appointment={a} />
                  </button>
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
