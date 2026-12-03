'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CalendarClock, Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SettingsPanelHead } from './settings-panel-head';

interface GoogleCalendarAccount {
  google_email: string;
  active: boolean;
  timezone: string;
  work_days: number[];
  open_time: string;
  close_time: string;
  slot_duration_minutes: number;
}

const WEEKDAYS = [
  { value: 0, key: 'mon' },
  { value: 1, key: 'tue' },
  { value: 2, key: 'wed' },
  { value: 3, key: 'thu' },
  { value: 4, key: 'fri' },
  { value: 5, key: 'sat' },
  { value: 6, key: 'sun' },
] as const;

const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120];

// A short, common subset — not every IANA zone, just the ones a
// Spanish/English-speaking business is actually likely to pick.
const TIMEZONE_OPTIONS = [
  'America/Lima',
  'America/Bogota',
  'America/Mexico_City',
  'America/Santiago',
  'America/Argentina/Buenos_Aires',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/Madrid',
];

export function GoogleCalendarPanel() {
  const t = useTranslations('Settings.googleCalendar');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { canEditSettings } = useAuth();

  const [account, setAccount] = useState<GoogleCalendarAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  // Local draft of the availability form — seeded from `account` once
  // it loads, then edited independently until Save.
  const [timezone, setTimezone] = useState('America/Lima');
  const [workDays, setWorkDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [openTime, setOpenTime] = useState('09:00');
  const [closeTime, setCloseTime] = useState('18:00');
  const [slotDuration, setSlotDuration] = useState(30);

  const loadAccount = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/google-calendar/account');
      if (!res.ok) {
        setAccount(null);
        return;
      }
      const body = (await res.json()) as { account: GoogleCalendarAccount | null };
      setAccount(body.account);
      if (body.account) {
        setTimezone(body.account.timezone);
        setWorkDays(body.account.work_days);
        setOpenTime(body.account.open_time.slice(0, 5));
        setCloseTime(body.account.close_time.slice(0, 5));
        setSlotDuration(body.account.slot_duration_minutes);
      }
    } catch {
      toast.error(t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    const connected = searchParams.get('connected');
    const error = searchParams.get('error');
    if (connected === '1') {
      toast.success(t('connected'));
      router.replace('/settings?tab=google');
    } else if (error) {
      toast.error(t('connectError'));
      router.replace('/settings?tab=google');
    }
  }, [searchParams, router, t]);

  async function disconnect() {
    setDisconnecting(true);
    try {
      const res = await fetch('/api/google-calendar/account', { method: 'DELETE' });
      if (!res.ok) {
        toast.error(t('errorGeneric'));
        return;
      }
      setAccount(null);
      toast.success(t('disconnected'));
    } catch {
      toast.error(t('errorGeneric'));
    } finally {
      setDisconnecting(false);
    }
  }

  function toggleDay(day: number) {
    setWorkDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()));
  }

  async function saveAvailability() {
    setSaving(true);
    try {
      const res = await fetch('/api/google-calendar/availability', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timezone,
          work_days: workDays,
          open_time: openTime,
          close_time: closeTime,
          slot_duration_minutes: slotDuration,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error((data && typeof data.error === 'string' && data.error) || t('errorGeneric'));
        return;
      }
      toast.success(t('availabilitySaved'));
    } catch {
      toast.error(t('errorGeneric'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <Card>
        <CardContent className="space-y-4 pt-6">
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : !account ? (
            <>
              <p className="text-sm text-muted-foreground">{t('notConnectedDesc')}</p>
              {canEditSettings ? (
                <a
                  href="/api/google-calendar/connect"
                  className={buttonVariants({ variant: 'default' })}
                >
                  {t('connectButton')}
                </a>
              ) : null}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <CalendarClock className="size-4 text-muted-foreground" />
                  <span className="text-sm font-medium">{account.google_email}</span>
                </div>
                {canEditSettings ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void disconnect()}
                    disabled={disconnecting}
                  >
                    {disconnecting && <Loader2 className="mr-1 size-3.5 animate-spin" />}
                    {t('disconnect')}
                  </Button>
                ) : null}
              </div>

              <div className="space-y-3 rounded-lg border border-border p-3">
                <div>
                  <Label className="mb-1 block text-xs text-muted-foreground">{t('timezoneLabel')}</Label>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    disabled={!canEditSettings}
                    className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="mb-1 block text-xs text-muted-foreground">{t('workDaysLabel')}</Label>
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAYS.map((day) => (
                      <button
                        key={day.value}
                        type="button"
                        disabled={!canEditSettings}
                        onClick={() => toggleDay(day.value)}
                        className={
                          workDays.includes(day.value)
                            ? 'rounded-full border border-primary bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary'
                            : 'rounded-full border border-border bg-muted px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground'
                        }
                      >
                        {t(`weekday.${day.key}`)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex gap-3">
                  <div className="flex-1">
                    <Label className="mb-1 block text-xs text-muted-foreground">{t('openTimeLabel')}</Label>
                    <Input
                      type="time"
                      value={openTime}
                      onChange={(e) => setOpenTime(e.target.value)}
                      disabled={!canEditSettings}
                    />
                  </div>
                  <div className="flex-1">
                    <Label className="mb-1 block text-xs text-muted-foreground">{t('closeTimeLabel')}</Label>
                    <Input
                      type="time"
                      value={closeTime}
                      onChange={(e) => setCloseTime(e.target.value)}
                      disabled={!canEditSettings}
                    />
                  </div>
                </div>

                <div>
                  <Label className="mb-1 block text-xs text-muted-foreground">{t('slotDurationLabel')}</Label>
                  <select
                    value={slotDuration}
                    onChange={(e) => setSlotDuration(Number(e.target.value))}
                    disabled={!canEditSettings}
                    className="h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  >
                    {DURATION_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {t('minutes', { minutes })}
                      </option>
                    ))}
                  </select>
                </div>

                {canEditSettings ? (
                  <Button onClick={() => void saveAvailability()} disabled={saving}>
                    {saving && <Loader2 className="mr-1 size-4 animate-spin" />}
                    {t('saveAvailability')}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
