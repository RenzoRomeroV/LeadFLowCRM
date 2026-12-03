'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Wallet } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';
import { DEFAULT_PAYMENT_MESSAGES } from '@/lib/payments/config';
import { normalizePeruPhone } from '@/lib/payments/validate-settings';
import { canBeApprover, isSimpleResultTemplate } from '@/lib/payments/settings-eligibility';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import type { AccountMember, PaymentMethodKind } from '@/types';

const KINDS: PaymentMethodKind[] = ['yape', 'plin'];
const SELECT_CLASS =
  'h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

// followup_message tiene su propia sección (Seguimiento automático).
type MessageKey = Exclude<keyof typeof DEFAULT_PAYMENT_MESSAGES, 'followup_message'>;
const MESSAGE_KEYS = (Object.keys(DEFAULT_PAYMENT_MESSAGES) as (keyof typeof DEFAULT_PAYMENT_MESSAGES)[]).filter(
  (k): k is MessageKey => k !== 'followup_message',
);

interface MethodForm {
  id: string | null;
  phone: string;
  holder_name: string;
  instructions: string;
  active: boolean;
  qr_image_path: string | null;
  qr_url: string | null;
}

const emptyMethod = (): MethodForm => ({
  id: null,
  phone: '',
  holder_name: '',
  instructions: '',
  active: true,
  qr_image_path: null,
  qr_url: null,
});

interface StageOption {
  id: string;
  name: string;
  pipelineName: string;
}

export function PaymentMethodsTab() {
  const t = useTranslations('Agents.payments');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [botSendsMethods, setBotSendsMethods] = useState(false);
  const [aiReviews, setAiReviews] = useState(false);
  const [approvers, setApprovers] = useState<string[]>([]);
  const [backup, setBackup] = useState('');
  const [retryMinutes, setRetryMinutes] = useState('5');
  const [timeoutMinutes, setTimeoutMinutes] = useState('10');
  const [tolerance, setTolerance] = useState('0');
  const [stageId, setStageId] = useState('');
  const [tagId, setTagId] = useState('');
  const [messages, setMessages] = useState<Record<MessageKey, string>>({
    pending_message: '',
    confirmed_message: '',
    not_received_message: '',
    handoff_message: '',
  });
  const [templateName, setTemplateName] = useState('');
  const [followupEnabled, setFollowupEnabled] = useState(false);
  const [followupMinutes, setFollowupMinutes] = useState('120');
  const [followupMessage, setFollowupMessage] = useState('');
  const [followupTemplate, setFollowupTemplate] = useState('');
  const [approverWaEnabled, setApproverWaEnabled] = useState(false);
  const [approverTemplate, setApproverTemplate] = useState('');
  // Celular local (9 dígitos) por encargado; se guarda como 51XXXXXXXXX.
  const [approverPhones, setApproverPhones] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<Record<PaymentMethodKind, MethodForm>>({
    yape: emptyMethod(),
    plin: emptyMethod(),
  });

  const [members, setMembers] = useState<AccountMember[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const [templates, setTemplates] = useState<{ name: string }[]>([]);
  const objectUrls = useRef(new Set<string>());
  useEffect(() => {
    const urls = objectUrls.current; // Set estable: nunca se reasigna
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);
  const [uploading, setUploading] = useState<PaymentMethodKind | null>(null);

  const load = useCallback(async () => {
    try {
      const supabase = createClient();
      const [settingsRes, memberList, pipelinesRes, stagesRes, tagsRes, templatesRes] = await Promise.all([
        fetch('/api/payments/settings', { cache: 'no-store' }),
        fetchAccountMembers(),
        supabase.from('pipelines').select('id, name').order('name'),
        supabase.from('pipeline_stages').select('id, name, pipeline_id, position').order('position'),
        supabase.from('tags').select('id, name').order('name'),
        supabase
          .from('message_templates')
          .select('name, body_text, header_type, header_content')
          .eq('status', 'APPROVED')
          .order('name'),
      ]);
      const data = await settingsRes.json().catch(() => ({}));
      if (!settingsRes.ok) {
        toast.error(data.error ?? t('loadFailed'));
        return;
      }

      const s = data.settings;
      if (s) {
        setEnabled(!!s.enabled);
        setBotSendsMethods(!!s.bot_sends_methods);
        setAiReviews(!!s.ai_reviews_vouchers);
        setApprovers(s.approver_user_ids ?? []);
        setBackup(s.backup_user_id ?? '');
        setRetryMinutes(String(s.retry_minutes ?? 5));
        setTimeoutMinutes(String(s.approver_timeout_minutes ?? 10));
        setTolerance(String(s.amount_tolerance ?? 0));
        setStageId(s.confirm_stage_id ?? '');
        setTagId(s.confirm_tag_id ?? '');
        setMessages({
          pending_message: s.pending_message ?? '',
          confirmed_message: s.confirmed_message ?? '',
          not_received_message: s.not_received_message ?? '',
          handoff_message: s.handoff_message ?? '',
        });
        setTemplateName(s.result_template_name ?? '');
        setFollowupEnabled(!!s.followup_enabled);
        setFollowupMinutes(String(s.followup_reminder_minutes ?? 120));
        setFollowupMessage(s.followup_message ?? '');
        setFollowupTemplate(s.followup_template_name ?? '');
        setApproverWaEnabled(!!s.approver_whatsapp_enabled);
        setApproverTemplate(s.approver_template_name ?? '');
        setApproverPhones(
          Object.fromEntries(
            Object.entries((s.approver_phones ?? {}) as Record<string, string>).map(([id, p]) => [
              id,
              String(p).replace(/^51(?=\d{9}$)/, ''),
            ]),
          ),
        );
      }

      const next = { yape: emptyMethod(), plin: emptyMethod() };
      for (const m of data.methods ?? []) {
        if (m.kind !== 'yape' && m.kind !== 'plin') continue;
        if (next[m.kind as PaymentMethodKind].id) continue;
        next[m.kind as PaymentMethodKind] = {
          id: m.id,
          phone: m.phone ?? '',
          holder_name: m.holder_name ?? '',
          instructions: m.instructions ?? '',
          active: m.active !== false,
          qr_image_path: m.qr_image_path ?? null,
          qr_url: m.qr_url ?? null,
        };
      }
      setMethods(next);

      // Solo agent/admin/owner pueden decidir pagos.
      setMembers(memberList.filter((m) => canBeApprover(m.role)));
      const pipelineNames = new Map<string, string>(
        ((pipelinesRes.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]),
      );
      setStages(
        ((stagesRes.data ?? []) as { id: string; name: string; pipeline_id: string }[]).map((st) => ({
          id: st.id,
          name: st.name,
          pipelineName: pipelineNames.get(st.pipeline_id) ?? '',
        })),
      );
      setTags((tagsRes.data ?? []) as { id: string; name: string }[]);
      // La plantilla se envía solo con su nombre: se omiten las que tienen variables o encabezado de medios.
      setTemplates(
        (
          (templatesRes.data ?? []) as {
            name: string;
            body_text?: string | null;
            header_type?: string | null;
            header_content?: string | null;
          }[]
        )
          .filter(isSimpleResultTemplate)
          .map((tpl) => ({ name: tpl.name })),
      );
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchMethod = (kind: PaymentMethodKind, patch: Partial<MethodForm>) =>
    setMethods((prev) => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));

  const toggleApprover = (id: string) =>
    setApprovers((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  async function uploadQr(kind: PaymentMethodKind, file: File | undefined) {
    if (!file) return;
    setUploading(kind);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('kind', kind);
      const res = await fetch('/api/payments/qr', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? t('qrUploadFailed'));
        return;
      }
      const prev = methods[kind].qr_url;
      if (prev?.startsWith('blob:')) {
        URL.revokeObjectURL(prev);
        objectUrls.current.delete(prev);
      }
      const objectUrl = URL.createObjectURL(file);
      objectUrls.current.add(objectUrl);
      patchMethod(kind, { qr_image_path: data.path, qr_url: objectUrl });
    } catch {
      toast.error(t('qrUploadFailed'));
    } finally {
      setUploading(null);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const toSave = KINDS.filter((k) => {
        const m = methods[k];
        return m.id || m.phone.trim() || m.holder_name.trim();
      });
      for (const kind of toSave) {
        if (!/^\d{9}$/.test(normalizePeruPhone(methods[kind].phone))) {
          toast.error(`${t(`kind.${kind}`)}: ${t('phoneInvalid')}`);
          return;
        }
      }

      for (const kind of toSave) {
        const m = methods[kind];
        const res = await fetch('/api/payments/methods', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: m.id ?? undefined,
            kind,
            phone: m.phone,
            holder_name: m.holder_name,
            instructions: m.instructions,
            active: m.active,
            qr_image_path: m.qr_image_path,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          toast.error(`${t(`kind.${kind}`)}: ${data.error ?? t('saveFailed')}`);
          return;
        }
        patchMethod(kind, { id: data.method?.id ?? m.id });
      }
      const settingsRes = await fetch('/api/payments/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          bot_sends_methods: botSendsMethods,
          ai_reviews_vouchers: aiReviews,
          approver_user_ids: approvers,
          backup_user_id: backup || null,
          retry_minutes: Number(retryMinutes),
          approver_timeout_minutes: Number(timeoutMinutes),
          amount_tolerance: Number(tolerance),
          confirm_stage_id: stageId || null,
          confirm_tag_id: tagId || null,
          ...messages,
          result_template_name: templateName || null,
          followup_enabled: followupEnabled,
          followup_reminder_minutes: Number(followupMinutes),
          followup_message: followupMessage || null,
          followup_template_name: followupTemplate || null,
          approver_whatsapp_enabled: approverWaEnabled,
          approver_template_name: approverTemplate || null,
          // Solo los encargados elegidos y el respaldo llevan teléfono.
          approver_phones: Object.fromEntries(
            Object.entries(approverPhones).filter(
              ([id, p]) => (approvers.includes(id) || id === backup) && p.trim() !== '',
            ),
          ),
        }),
      });
      if (!settingsRes.ok) {
        const data = await settingsRes.json().catch(() => ({}));
        toast.error(data.error ?? t('saveFailed'));
        return;
      }

      toast.success(t('saved'));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  // Solo los encargados elegidos y el respaldo llevan teléfono.
  const phoneMembers = members.filter((m) => approvers.includes(m.user_id) || m.user_id === backup);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-start justify-between gap-4 rounded-lg border bg-card p-4">
        <div className="flex gap-3">
          <Wallet className="mt-0.5 h-5 w-5 text-primary" />
          <div>
            <Label className="text-sm font-semibold">{t('masterTitle')}</Label>
            <p className="text-sm text-muted-foreground">{t('masterHint')}</p>
          </div>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={t('masterTitle')} />
      </div>

      {enabled && (
        <>
          <section className="space-y-4">
            <h2 className="text-base font-semibold">{t('methodsTitle')}</h2>
            {KINDS.map((kind) => {
              const m = methods[kind];
              return (
                <div key={kind} className="space-y-3 rounded-lg border bg-card p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-medium">{t(`kind.${kind}`)}</h3>
                    <label className="flex items-center gap-2 text-sm">
                      {t('active')}
                      <Switch
                        checked={m.active}
                        onCheckedChange={(v) => patchMethod(kind, { active: v })}
                        aria-label={`${t(`kind.${kind}`)} - ${t('active')}`}
                      />
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`${kind}-phone`}>{t('phone')}</Label>
                      <Input
                        id={`${kind}-phone`}
                        inputMode="tel"
                        placeholder="999 999 999"
                        value={m.phone}
                        onChange={(e) => patchMethod(kind, { phone: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`${kind}-holder`}>{t('holder')}</Label>
                      <Input
                        id={`${kind}-holder`}
                        maxLength={80}
                        value={m.holder_name}
                        onChange={(e) => patchMethod(kind, { holder_name: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">{t('holderHint')}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${kind}-instructions`}>{t('instructions')}</Label>
                    <Textarea
                      id={`${kind}-instructions`}
                      maxLength={500}
                      rows={2}
                      value={m.instructions}
                      onChange={(e) => patchMethod(kind, { instructions: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`${kind}-qr`}>{t('qr')}</Label>
                    <div className="flex items-center gap-3">
                      {m.qr_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={m.qr_url}
                          alt={t('qrAlt', { kind: t(`kind.${kind}`) })}
                          className="h-24 w-24 rounded-md border object-contain"
                        />
                      )}
                      <div className="space-y-1">
                        <input
                          id={`${kind}-qr`}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploading === kind}
                          onChange={(e) => {
                            void uploadQr(kind, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                          className="block text-sm"
                        />
                        <p className="text-xs text-muted-foreground">{t('qrHint')}</p>
                        {m.qr_image_path && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => patchMethod(kind, { qr_image_path: null, qr_url: null })}
                          >
                            {t('qrRemove')}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-4">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={botSendsMethods}
                onChange={(e) => setBotSendsMethods(e.target.checked)}
              />
              <span>{t('botSendsMethods')}</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={aiReviews}
                onChange={(e) => setAiReviews(e.target.checked)}
              />
              <span>{t('aiReviews')}</span>
            </label>
            <p className="ml-6 text-xs text-muted-foreground">{t('aiReviewsHint')}</p>
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-base font-semibold">{t('approversTitle')}</h2>
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {members.map((m) => (
                <label key={m.user_id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={approvers.includes(m.user_id)}
                    onChange={() => toggleApprover(m.user_id)}
                  />
                  {memberLabel(m)}
                </label>
              ))}
            </div>
            {approvers.length === 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400">{t('noApprovers')}</p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="pay-backup">{t('backup')}</Label>
              <select
                id="pay-backup"
                className={SELECT_CLASS}
                value={backup}
                onChange={(e) => setBackup(e.target.value)}
              >
                <option value="">{t('none')}</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {memberLabel(m)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="pay-retry">{t('retryMinutes')}</Label>
                <Input
                  id="pay-retry"
                  type="number"
                  min={1}
                  max={120}
                  value={retryMinutes}
                  onChange={(e) => setRetryMinutes(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-timeout">{t('timeoutMinutes')}</Label>
                <Input
                  id="pay-timeout"
                  type="number"
                  min={1}
                  max={240}
                  value={timeoutMinutes}
                  onChange={(e) => setTimeoutMinutes(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-tolerance">{t('tolerance')}</Label>
                <Input
                  id="pay-tolerance"
                  type="number"
                  min={0}
                  step="0.01"
                  value={tolerance}
                  onChange={(e) => setTolerance(e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-base font-semibold">{t('onConfirmTitle')}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pay-stage">{t('stage')}</Label>
                <select
                  id="pay-stage"
                  className={SELECT_CLASS}
                  value={stageId}
                  onChange={(e) => setStageId(e.target.value)}
                >
                  <option value="">{t('none')}</option>
                  {stages.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.pipelineName ? `${s.pipelineName} · ${s.name}` : s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-tag">{t('tag')}</Label>
                <select
                  id="pay-tag"
                  className={SELECT_CLASS}
                  value={tagId}
                  onChange={(e) => setTagId(e.target.value)}
                >
                  <option value="">{t('none')}</option>
                  {tags.map((tg) => (
                    <option key={tg.id} value={tg.id}>
                      {tg.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-base font-semibold">{t('messagesTitle')}</h2>
            {MESSAGE_KEYS.map((key) => (
              <div key={key} className="space-y-1.5">
                <Label htmlFor={`pay-${key}`}>{t(`messages.${key}`)}</Label>
                <Textarea
                  id={`pay-${key}`}
                  rows={2}
                  maxLength={1000}
                  placeholder={DEFAULT_PAYMENT_MESSAGES[key]}
                  value={messages[key]}
                  onChange={(e) => setMessages((prev) => ({ ...prev, [key]: e.target.value }))}
                />
              </div>
            ))}
            <div className="space-y-1.5">
              <Label htmlFor="pay-template">{t('template')}</Label>
              <select
                id="pay-template"
                className={SELECT_CLASS}
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
              >
                <option value="">{t('none')}</option>
                {templates.map((tpl) => (
                  <option key={tpl.name} value={tpl.name}>
                    {tpl.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">{t('templateHint')}</p>
            </div>
          </section>
          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-base font-semibold">{t('followupTitle')}</h2>
            <p className="text-xs text-muted-foreground">{t('followupHint')}</p>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={followupEnabled}
                onChange={(e) => setFollowupEnabled(e.target.checked)}
              />
              <span>{t('followupEnabled')}</span>
            </label>
            {followupEnabled && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-followup-minutes">{t('followupMinutes')}</Label>
                  <Input
                    id="pay-followup-minutes"
                    type="number"
                    min={15}
                    max={1380}
                    value={followupMinutes}
                    onChange={(e) => setFollowupMinutes(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-followup-message">{t('followupMessage')}</Label>
                  <Textarea
                    id="pay-followup-message"
                    rows={2}
                    maxLength={1000}
                    placeholder={DEFAULT_PAYMENT_MESSAGES.followup_message}
                    value={followupMessage}
                    onChange={(e) => setFollowupMessage(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-followup-template">{t('followupTemplate')}</Label>
                  <select
                    id="pay-followup-template"
                    className={SELECT_CLASS}
                    value={followupTemplate}
                    onChange={(e) => setFollowupTemplate(e.target.value)}
                  >
                    <option value="">{t('none')}</option>
                    {templates.map((tpl) => (
                      <option key={tpl.name} value={tpl.name}>
                        {tpl.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">{t('templateHint')}</p>
                </div>
              </>
            )}
          </section>

          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="text-base font-semibold">{t('approverWaTitle')}</h2>
            <p className="text-xs text-muted-foreground">{t('approverWaHint')}</p>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={approverWaEnabled}
                onChange={(e) => setApproverWaEnabled(e.target.checked)}
              />
              <span>{t('approverWaEnabled')}</span>
            </label>
            {approverWaEnabled && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-approver-template">{t('approverWaTemplate')}</Label>
                  <select
                    id="pay-approver-template"
                    className={SELECT_CLASS}
                    value={approverTemplate}
                    onChange={(e) => setApproverTemplate(e.target.value)}
                  >
                    <option value="">{t('none')}</option>
                    {templates.map((tpl) => (
                      <option key={tpl.name} value={tpl.name}>
                        {tpl.name}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">{t('templateHint')}</p>
                </div>
                {phoneMembers.length === 0 && (
                  <p className="text-xs text-muted-foreground">{t('approverPhonesEmpty')}</p>
                )}
                {phoneMembers.map((m) => (
                  <div key={m.user_id} className="space-y-1.5">
                    <Label htmlFor={`pay-phone-${m.user_id}`}>
                      {t('approverPhone', { name: memberLabel(m) })}
                    </Label>
                    <Input
                      id={`pay-phone-${m.user_id}`}
                      type="tel"
                      inputMode="tel"
                      placeholder={t('approverPhonePlaceholder')}
                      value={approverPhones[m.user_id] ?? ''}
                      onChange={(e) =>
                        setApproverPhones((prev) => ({ ...prev, [m.user_id]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </>
            )}
          </section>
        </>
      )}

      <Button onClick={() => void save()} disabled={saving}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {t('save')}
      </Button>
    </div>
  );
}
