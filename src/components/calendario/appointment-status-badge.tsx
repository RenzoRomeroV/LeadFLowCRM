"use client";

import { useTranslations } from "next-intl";
import { CheckCircle2, CalendarX2, History, Clock } from "lucide-react";
import { computeDisplayStatus } from "@/lib/appointments/status";
import type { AppointmentRow } from "./types";

export function AppointmentStatusBadge({ appointment }: { appointment: AppointmentRow }) {
  const t = useTranslations("Calendario.status");
  const display = computeDisplayStatus(appointment.status, appointment.end_at);

  const style: Record<typeof display, string> = {
    confirmed: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
    completed: "bg-green-500/10 text-green-600 dark:text-green-400",
    rescheduled: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    cancelled: "bg-red-500/10 text-red-500",
  };
  const Icon: Record<typeof display, typeof CheckCircle2> = {
    confirmed: Clock,
    completed: CheckCircle2,
    rescheduled: History,
    cancelled: CalendarX2,
  };
  const IconComponent = Icon[display];

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${style[display]}`}
    >
      <IconComponent className="h-3 w-3" />
      {t(display)}
    </span>
  );
}
