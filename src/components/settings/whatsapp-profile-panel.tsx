'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { BadgeCheck, Camera, Loader2, Plus, Store, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  PROFILE_LIMITS,
  VERTICAL_OPTIONS,
  type ProfileFields,
} from '@/lib/whatsapp/business-profile';
import { SettingsPanelHead } from './settings-panel-head';

interface MetaProfile {
  about?: string;
  address?: string;
  description?: string;
  email?: string;
  profile_picture_url?: string;
  websites?: string[];
  vertical?: string;
}

interface FormState {
  about: string;
  description: string;
  email: string;
  address: string;
  vertical: string;
  websites: string[];
}

const EMPTY_FORM: FormState = {
  about: '',
  description: '',
  email: '',
  address: '',
  vertical: 'UNDEFINED',
  websites: [],
};

function toForm(p: MetaProfile): FormState {
  return {
    about: p.about ?? '',
    description: p.description ?? '',
    email: p.email ?? '',
    address: p.address ?? '',
    vertical: p.vertical || 'UNDEFINED',
    websites: p.websites ?? [],
  };
}

type Status = 'loading' | 'not_connected' | 'forbidden' | 'error' | 'ready';

function Counter({ value, max }: { value: string; max: number }) {
  return (
    <span
      className={
        value.length > max ? 'text-destructive' : 'text-muted-foreground'
      }
    >
      {value.length}/{max}
    </span>
  );
}

/**
 * Admin-only editor for the WhatsApp Business profile. Meta is the source
 * of truth: the form loads from it and every save re-reads it.
 */
export function WhatsAppProfilePanel() {
  const t = useTranslations('Settings.whatsappProfile');
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);

  const [status, setStatus] = useState<Status>('loading');
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [verifiedName, setVerifiedName] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/whatsapp/profile', { cache: 'no-store' })
      .then(async (r) => ({
        ok: r.ok,
        code: r.status,
        body: await r.json().catch(() => ({})),
      }))
      .then(({ ok, code, body }) => {
        if (cancelled) return;
        if (!ok) {
          setStatus(code === 403 ? 'forbidden' : 'error');
          return;
        }
        if (!body.connected) {
          setStatus('not_connected');
          return;
        }
        setForm(toForm(body.profile ?? {}));
        setPhotoUrl(body.profile?.profile_picture_url ?? null);
        setVerifiedName(body.verifiedName ?? null);
        setPhone(body.displayPhoneNumber ?? null);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const errorText = (body: { error?: string; message?: string } | null) => {
    const code = body?.error;
    if (code && t.has(`errors.${code}`)) {
      const base = t(`errors.${code}`);
      return code === 'meta_rejected' && body?.message
        ? `${base} ${body.message}`
        : base;
    }
    return t('errors.generic');
  };

  const goToWhatsApp = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', 'whatsapp');
    router.replace(`/settings?${params.toString()}`, { scroll: false });
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    try {
      const payload: ProfileFields = { ...form };
      const res = await fetch('/api/whatsapp/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(errorText(body));
        return;
      }
      setForm(toForm(body.profile ?? {}));
      setPhotoUrl(body.profile?.profile_picture_url ?? photoUrl);
      toast.success(t('saved'));
    } catch {
      toast.error(t('errors.generic'));
    } finally {
      setSaving(false);
    }
  };

  const onPickPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (fileRef.current) fileRef.current.value = '';
    if (!/^image\/(jpeg|png)$/.test(file.type)) {
      toast.error(t('errors.photo_type'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(t('errors.photo_too_large'));
      return;
    }
    const localUrl = URL.createObjectURL(file);
    const previous = photoUrl;
    setPhotoUrl(localUrl);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.set('file', file);
      const res = await fetch('/api/whatsapp/profile/photo', {
        method: 'POST',
        body: fd,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setPhotoUrl(previous);
        toast.error(errorText(body));
        return;
      }
      setPhotoUrl(body.profile?.profile_picture_url ?? localUrl);
      toast.success(t('photoSaved'));
    } catch {
      setPhotoUrl(previous);
      toast.error(t('errors.generic'));
    } finally {
      setUploading(false);
    }
  };

  const head = <SettingsPanelHead title={t('title')} description={t('description')} />;

  if (status === 'loading') {
    return (
      <section className="animate-in fade-in-50 duration-200">
        {head}
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
        </div>
      </section>
    );
  }

  if (status === 'not_connected') {
    return (
      <section className="animate-in fade-in-50 max-w-3xl duration-200">
        {head}
        <Card>
          <CardContent className="flex flex-col items-start gap-3 py-6">
            <div className="text-base font-semibold text-foreground">
              {t('notConnectedTitle')}
            </div>
            <p className="text-sm text-muted-foreground">{t('notConnectedDesc')}</p>
            <Button type="button" onClick={goToWhatsApp}>
              {t('goConnect')}
            </Button>
          </CardContent>
        </Card>
      </section>
    );
  }

  if (status === 'forbidden') {
    return (
      <section className="animate-in fade-in-50 max-w-3xl duration-200">
        {head}
        <Alert>
          <AlertDescription>{t('adminOnly')}</AlertDescription>
        </Alert>
      </section>
    );
  }

  if (status === 'error') {
    return (
      <section className="animate-in fade-in-50 max-w-3xl duration-200">
        {head}
        <Alert variant="destructive">
          <AlertDescription>{t('loadFailed')}</AlertDescription>
        </Alert>
      </section>
    );
  }

  const overLimit =
    form.about.length > PROFILE_LIMITS.about ||
    form.description.length > PROFILE_LIMITS.description ||
    form.email.length > PROFILE_LIMITS.email ||
    form.address.length > PROFILE_LIMITS.address;

  const previewSites = form.websites.filter((w) => w.trim());

  return (
    <section className="animate-in fade-in-50 duration-200">
      {head}

      <Alert className="mb-5">
        <AlertDescription>{t('nameNotice')}</AlertDescription>
      </Alert>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <Card>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
                {photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoUrl} alt="" className="size-full object-cover" />
                ) : (
                  <Store className="size-6 text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="hidden"
                  onChange={(e) => onPickPhoto(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Camera />
                  )}
                  {uploading ? t('uploadingPhoto') : t('changePhoto')}
                </Button>
                <p className="text-xs text-muted-foreground">{t('photoHint')}</p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="wap-about">{t('about')}</Label>
                <Counter value={form.about} max={PROFILE_LIMITS.about} />
              </div>
              <Input
                id="wap-about"
                value={form.about}
                placeholder={t('aboutPlaceholder')}
                onChange={(e) => set('about', e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="wap-desc">{t('descriptionLabel')}</Label>
                <Counter value={form.description} max={PROFILE_LIMITS.description} />
              </div>
              <Textarea
                id="wap-desc"
                rows={4}
                value={form.description}
                placeholder={t('descriptionPlaceholder')}
                onChange={(e) => set('description', e.target.value)}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Label htmlFor="wap-email">{t('email')}</Label>
                  <Counter value={form.email} max={PROFILE_LIMITS.email} />
                </div>
                <Input
                  id="wap-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => set('email', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t('vertical')}</Label>
                <Select
                  value={form.vertical}
                  onValueChange={(v) => set('vertical', v ?? 'UNDEFINED')}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {(v: string) => t(`verticals.${v || 'UNDEFINED'}`)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {VERTICAL_OPTIONS.map((v) => (
                      <SelectItem key={v} value={v}>
                        {t(`verticals.${v}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor="wap-address">{t('address')}</Label>
                <Counter value={form.address} max={PROFILE_LIMITS.address} />
              </div>
              <Input
                id="wap-address"
                value={form.address}
                onChange={(e) => set('address', e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>{t('websites')}</Label>
              {form.websites.map((w, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    value={w}
                    inputMode="url"
                    placeholder={t('websitePlaceholder')}
                    onChange={(e) =>
                      set(
                        'websites',
                        form.websites.map((x, j) => (j === i ? e.target.value : x)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('removeWebsite')}
                    onClick={() =>
                      set(
                        'websites',
                        form.websites.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <X />
                  </Button>
                </div>
              ))}
              {form.websites.length < PROFILE_LIMITS.websites ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => set('websites', [...form.websites, ''])}
                >
                  <Plus />
                  {t('addWebsite')}
                </Button>
              ) : null}
            </div>

            <div className="flex justify-end">
              <Button type="button" onClick={save} disabled={saving || overLimit}>
                {saving ? <Loader2 className="animate-spin" /> : null}
                {saving ? t('saving') : t('save')}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-2 xl:sticky xl:top-4">
          <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t('preview')}
          </div>
          <Card className="overflow-hidden">
            <CardContent className="space-y-3 text-center">
              <div className="mx-auto flex size-20 items-center justify-center overflow-hidden rounded-full bg-muted">
                {photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoUrl} alt="" className="size-full object-cover" />
                ) : (
                  <Store className="size-8 text-muted-foreground" />
                )}
              </div>
              <div>
                <div className="flex items-center justify-center gap-1 text-base font-semibold text-foreground">
                  <span className="truncate">
                    {verifiedName || t('previewNoName')}
                  </span>
                  <BadgeCheck className="size-4 shrink-0 text-primary" />
                </div>
                <div className="text-xs text-muted-foreground">
                  {t('businessAccount')}
                  {phone ? ` · ${phone}` : ''}
                </div>
              </div>
              <p className="text-sm break-words text-foreground">
                {form.about || (
                  <span className="text-muted-foreground">{t('previewNoAbout')}</span>
                )}
              </p>
              {form.description ? (
                <p className="text-left text-sm break-words whitespace-pre-line text-muted-foreground">
                  {form.description}
                </p>
              ) : null}
              <dl className="space-y-1 text-left text-xs break-words text-muted-foreground">
                {form.vertical && form.vertical !== 'UNDEFINED' ? (
                  <dd>{t(`verticals.${form.vertical}`)}</dd>
                ) : null}
                {form.email ? <dd>{form.email}</dd> : null}
                {form.address ? <dd>{form.address}</dd> : null}
                {previewSites.map((w, i) => (
                  <dd key={i} className="text-primary">
                    {w}
                  </dd>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  );
}
