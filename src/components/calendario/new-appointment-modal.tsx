"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toLocalDateInputValue, toLocalTimeInputValue } from "@/lib/datetime/local-datetime";

const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120];

interface NewAppointmentModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

export function NewAppointmentModal({ open, onClose, onCreated }: NewAppointmentModalProps) {
  const t = useTranslations("Calendario.newAppointment");
  const now = new Date();

  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(toLocalDateInputValue(now));
  const [time, setTime] = useState(toLocalTimeInputValue(now));
  const [duration, setDuration] = useState(30);
  const [saving, setSaving] = useState(false);

  function reset() {
    setClientName("");
    setClientEmail("");
    setClientPhone("");
    setReason("");
    setDate(toLocalDateInputValue(new Date()));
    setTime(toLocalTimeInputValue(new Date()));
    setDuration(30);
  }

  async function submit() {
    if (!clientName.trim() || !clientEmail.trim() || !date || !time) {
      toast.error(t("requiredFields"));
      return;
    }
    setSaving(true);
    try {
      const startAt = new Date(`${date}T${time}:00`).toISOString();
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: clientName.trim(),
          client_email: clientEmail.trim(),
          client_phone: clientPhone.trim() || undefined,
          reason: reason.trim() || undefined,
          start_at: startAt,
          duration_minutes: duration,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error((data && typeof data.error === "string" && data.error) || t("error"));
        return;
      }
      toast.success(t("created"));
      reset();
      onCreated();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="mb-1 block text-xs text-muted-foreground">{t("nameLabel")}</Label>
            <Input value={clientName} onChange={(e) => setClientName(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1 block text-xs text-muted-foreground">{t("emailLabel")}</Label>
            <Input
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder={t("emailPlaceholder")}
            />
          </div>
          <div>
            <Label className="mb-1 block text-xs text-muted-foreground">{t("phoneLabel")}</Label>
            <Input value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1 block text-xs text-muted-foreground">{t("reasonLabel")}</Label>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-16" />
          </div>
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
            <Label className="mb-1 block text-xs text-muted-foreground">{t("durationLabel")}</Label>
            <select
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
            >
              {DURATION_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t("minutes", { minutes })}
                </option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t("cancel")}
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            {t("send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
