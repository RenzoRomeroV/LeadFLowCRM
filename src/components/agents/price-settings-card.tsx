'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { PriceConflictAction } from '@/types';

const SELECT_CLASS =
  'h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

export function PriceSettingsCard() {
  const t = useTranslations('Agents.prices.card');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [useProducts, setUseProducts] = useState(false);
  const [verify, setVerify] = useState(true); // DB default when the account has no row yet
  const [action, setAction] = useState<PriceConflictAction>('ask_approver');
  const [timeout, setTimeoutMinutes] = useState('10');
  // Never let Save run on hardcoded defaults: it needs one successful load first.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/ai/price-settings', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) {
          setLoadFailed(true);
          return;
        }
        setLoadFailed(false);
        const s = data.settings;
        if (s) {
          setUseProducts(!!s.use_products);
          setVerify(!!s.verify_prices);
          setAction(s.conflict_action === 'handoff' ? 'handoff' : 'ask_approver');
          setTimeoutMinutes(String(s.approver_timeout_minutes ?? 10));
        }
      } catch {
        if (alive) setLoadFailed(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  async function save() {
    const minutes = Number(timeout);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
      toast.error(t('timeoutInvalid'));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/ai/price-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          use_products: useProducts,
          verify_prices: verify,
          conflict_action: action,
          approver_timeout_minutes: minutes,
        }),
      });
      if (!res.ok) {
        toast.error(t('saveFailed'));
        return;
      }
      toast.success(t('saved'));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
      </div>
    );
  }

  if (loadFailed) {
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4 text-sm">
        <p role="alert" className="text-red-700 dark:text-red-300">
          {t('loadFailed')}
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setLoading(true);
            setLoadFailed(false);
            setReloadKey((k) => k + 1);
          }}
        >
          {t('retry')}
        </Button>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2">
        <Tag className="h-5 w-5 text-primary" />
        <h2 className="text-base font-semibold">{t('title')}</h2>
      </div>

      <div className="flex items-start justify-between gap-4">
        <div>
          <Label className="text-sm font-medium">{t('useProducts')}</Label>
          <p className="text-xs text-muted-foreground">{t('useProductsHint')}</p>
        </div>
        <Switch checked={useProducts} onCheckedChange={setUseProducts} aria-label={t('useProducts')} />
      </div>

      <div className="flex items-start justify-between gap-4">
        <div>
          <Label className="text-sm font-medium">{t('verify')}</Label>
          <p className="text-xs text-muted-foreground">{t('verifyHint')}</p>
          {verify && !useProducts && (
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t('verifyNeedsProducts')}</p>
          )}
        </div>
        <Switch checked={verify} onCheckedChange={setVerify} aria-label={t('verify')} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="price-action">{t('conflictAction')}</Label>
          <select
            id="price-action"
            className={SELECT_CLASS}
            value={action}
            onChange={(e) => setAction(e.target.value as PriceConflictAction)}
          >
            <option value="ask_approver">{t('askApprover')}</option>
            <option value="handoff">{t('handoff')}</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="price-timeout">{t('timeout')}</Label>
          <Input
            id="price-timeout"
            type="number"
            min={1}
            max={240}
            value={timeout}
            onChange={(e) => setTimeoutMinutes(e.target.value)}
          />
        </div>
      </div>

      <Button onClick={() => void save()} disabled={saving}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {t('save')}
      </Button>
    </section>
  );
}
