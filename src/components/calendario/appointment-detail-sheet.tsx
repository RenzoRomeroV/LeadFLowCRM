"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Mail, Phone, Video, Bell, CalendarClock, Ban } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toLocalDateInputValue, toLocalTimeInputValue } from "@/lib/datetime/local-datetime";
import { AppointmentStatusBadge } from "./appointment-status-badge";
import type { AppointmentRow } from "./types";

interface AppointmentDetailSheetProps {
  appointment: AppointmentRow | null;
  onClose: () => void;
  onChanged: () => void;
}

type ActionMode = null | "reschedule" | "cancel";

export function AppointmentDetailSheet({ appointment, onClose, onChanged }: AppointmentDetailSheetProps) {
  const t = useTranslations("Calendario.detail");
  const [mode, setMode] = useState<ActionMode>(null);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(30);
  const [saving, setSaving] = useState(false);
  const [reminding, setReminding] = useState(false);

  function openReschedule() {
    if (!appointment) return;
    const start = new Date(appointment.start_at);
    const end = new Date(appointment.end_at);
    setDate(toLocalDateInputValue(start));
    setTime(toLocalTimeInputValue(start));
    setDuration(Math.max(Math.round((end.getTime() - start.getTime()) / 60_000), 5));
    setReason("");
    setMode("reschedule");
  }

  function openCancel() {
    setReason("");
    setMode("cancel");
  }

  function closeAction() {
    setMode(null);
    setReason("");
  }

  async function remind() {
    if (!appointment) return;
    setReminding(true);
    try {
      const res = await fetch(`/api/appointments/${appointment.id}/remind`, { method: "PATCH" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error((data && typeof data.error === "string" && data.error) || t("error"));
        return;
      }
      toast.success(t("reminderSent"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setReminding(false);
    }
  }

  async function confirmReschedule() {
    if (!appointment || !date || !time || !reason.trim()) {
      toast.error(t("reasonRequired"));
      return;
    }
    setSaving(true);
    try {
      const startAt = new Date(`${date}T${time}:00`).toISOString();
      const res = await fetch(`/api/appointments/${appointment.id}/reschedule`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start_at: startAt, duration_minutes: duration, reason: reason.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error((data && typeof data.error === "string" && data.error) || t("error"));
        return;
      }
      toast.success(t("rescheduled"));
      closeAction();
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setSaving(false);
    }
  }

  async function confirmCancel() {
    if (!appointment || !reason.trim()) {
      toast.error(t("reasonRequired"));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/appointments/${appointment.id}/cancel`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error((data && typeof data.error === "string" && data.error) || t("error"));
        return;
      }
      if (data && data.google_event_removed === false) {
        toast.warning(t("cancelledGoogleEventWarning"));
      } else {
        toast.success(t("cancelled"));
      }
      closeAction();
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setSaving(false);
    }
  }

  const canAct = appointment?.status === "confirmed";

  return (
    <Sheet
      open={appointment != null}
      onOpenChange={(o) => {
        if (!o) {
          closeAction();
          onClose();
        }
      }}
    >
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader className="border-b border-border/50 p-4">
          <SheetTitle className="text-popover-foreground">{t("title")}</SheetTitle>
        </SheetHeader>
        {appointment ? (
          <div className="space-y-4 overflow-y-auto p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                {appointment.client_name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{appointment.client_name}</p>
                <AppointmentStatusBadge appointment={appointment} />
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
              <p className="text-foreground">
                {new Date(appointment.start_at).toLocaleString()} —{" "}
                {new Date(appointment.end_at).toLocaleTimeString()}
              </p>
              <p className="flex items-center gap-2 text-muted-foreground">
                <Mail className="h-3.5 w-3.5" /> {appointment.client_email}
              </p>
              {appointment.client_phone ? (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Phone className="h-3.5 w-3.5" /> {appointment.client_phone}
                </p>
              ) : null}
              {appointment.reason ? (
                <p className="text-muted-foreground">{appointment.reason}</p>
              ) : null}
              {appointment.status === "rescheduled" && appointment.reschedule_reason ? (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  {t("rescheduleReasonLabel")}: {appointment.reschedule_reason}
                </p>
              ) : null}
              {appointment.status === "cancelled" && appointment.cancel_reason ? (
                <p className="text-xs text-red-500">
                  {t("cancelReasonLabel")}: {appointment.cancel_reason}
                </p>
              ) : null}
            </div>

            {appointment.meet_link ? (
              <a
                href={appointment.meet_link}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 rounded-lg border border-primary bg-primary/10 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/20"
              >
                <Video className="h-4 w-4" />
                {t("joinMeet")}
              </a>
            ) : null}

            {canAct && mode === null ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => void remind()} disabled={reminding}>
                  {reminding ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Bell className="mr-1 h-3.5 w-3.5" />
                  )}
                  {t("remind")}
                </Button>
                <Button variant="outline" size="sm" onClick={openReschedule}>
                  <CalendarClock className="mr-1 h-3.5 w-3.5" />
                  {t("reschedule")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openCancel}
                  className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
                >
                  <Ban className="mr-1 h-3.5 w-3.5" />
                  {t("cancel")}
                </Button>
              </div>
            ) : null}

            {mode === "reschedule" ? (
              <div className="space-y-3 rounded-lg border border-border p-3">
                <p className="text-sm font-medium text-foreground">{t("reschedule")}</p>
                <div className="flex gap-3">
                  <div className="flex-1">
                    <Label className="mb-1 block text-xs text-muted-foreground">{t("dateLabel")}</Label>
                    <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                  </div>
                  <div className="flex-1">
                    <Label className="mb-1 block text-xs text-muted-foreground">{t("timeLabel")}</Label>
                    <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                  </div>
                </div>
                <div>
                  <Label className="mb-1 block text-xs text-muted-foreground">
                    {t("rescheduleReasonLabel")}
                  </Label>
                  <Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-16" />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={closeAction} disabled={saving}>
                    {t("cancelAction")}
                  </Button>
                  <Button size="sm" onClick={() => void confirmReschedule()} disabled={saving}>
                    {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                    {t("confirmReschedule")}
                  </Button>
                </div>
              </div>
            ) : null}

            {mode === "cancel" ? (
              <div className="space-y-3 rounded-lg border border-border p-3">
                <p className="text-sm font-medium text-foreground">{t("cancel")}</p>
                <div>
                  <Label className="mb-1 block text-xs text-muted-foreground">
                    {t("cancelReasonLabel")}
                  </Label>
                  <Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-16" />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={closeAction} disabled={saving}>
                    {t("cancelAction")}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void confirmCancel()}
                    disabled={saving}
                    className="bg-red-500 text-white hover:bg-red-600"
                  >
                    {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                    {t("confirmCancel")}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
