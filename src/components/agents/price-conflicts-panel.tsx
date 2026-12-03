'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { createLatestGuard } from '@/lib/payments/latest-wins';
import {
  formatMentions,
  formatPrice,
  formatSkipped,
  parsePriceInput,
  PRICE_SCAN_EVENT,
  scanOutcomeKey,
  priceSourceLabelKey,
  type SkippedFragment,
} from '@/lib/prices/ui-helpers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PriceConflict } from '@/types';

const KNOWN_ERRORS = ['not_found', 'not_open', 'no_product_price', 'invalid_price', 'save_failed'];

type Skipped = SkippedFragment;

export function PriceConflictsPanel() {
  const t = useTranslations('Agents.prices.panel');
  const tRoot = useTranslations();
  const [conflicts, setConflicts] = useState<PriceConflict[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [otherFor, setOtherFor] = useState<string | null>(null);
  const [otherValue, setOtherValue] = useState('');
  // Fragments the server could not replace, kept per conflict until the next action.
  const [skipped, setSkipped] = useState<Record<string, Skipped[]>>({});
  const guardRef = useRef(createLatestGuard());
  // Product names by conflict id, so notes for resolved conflicts can still name the product.
  const namesRef = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    const guard = guardRef.current;
    const token = guard.next();
    const { data, error } = await createClient()
      .from('price_conflicts')
      .select('*')
      .eq('status', 'open')
      .order('created_at', { ascending: false });
    if (!guard.isCurrent(token)) return;
    setLoading(false);
    // A read error is not "no conflicts": keep what we had and say so.
    if (error) {
      setReadFailed(true);
      return;
    }
    setReadFailed(false);
    setConflicts((data ?? []) as PriceConflict[]);
  }, []);

  useEffect(() => {
    const guard = guardRef.current;
    return () => guard.invalidate();
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    window.addEventListener(PRICE_SCAN_EVENT, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener(PRICE_SCAN_EVENT, refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  async function scan() {
    setScanning(true);
    try {
      const res = await fetch('/api/ai/price-conflicts/scan', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      const outcome = scanOutcomeKey(res.ok, data);
      if (!res.ok) {
        toast.error(t(outcome ?? 'scanFailed'));
        return;
      }
      if (outcome) toast.warning(t(outcome));
      await load();
    } catch {
      toast.error(t('scanFailed'));
    } finally {
      setScanning(false);
    }
  }

  async function act(
    c: PriceConflict,
    body: { action: 'use_products' | 'set_price' | 'ignore'; price?: number },
  ) {
    setBusyId(c.id);
    namesRef.current.set(c.id, c.product_name);
    try {
      const res = await fetch(`/api/ai/price-conflicts/${c.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = String(data.error ?? '');
        toast.error(t(`errors.${KNOWN_ERRORS.includes(code) ? code : 'generic'}`));
        if (code === 'not_found' || code === 'not_open') await load();
        return;
      }
      setOtherFor(null);
      setOtherValue('');
      const left = (data.skipped ?? []) as Skipped[];
      setSkipped((prev) => ({ ...prev, [c.id]: left }));
      if (left.length === 0 || body.action === 'ignore') toast.success(t(body.action === 'ignore' ? 'ignored' : 'done'));
      await load();
    } catch {
      toast.error(t('errors.generic'));
    } finally {
      setBusyId(null);
    }
  }

  const skippedText = (items: Skipped[], product: string) =>
    t('checkByHand', {
      items: formatSkipped(items, product, {
        source: (s) => tRoot(priceSourceLabelKey(s)),
        reason: (k) => t(`reasons.${k}`),
      }).join(', '),
    });

  // Resolved conflicts leave the open list but may still have fragments to review by hand.
  const leftovers = Object.entries(skipped).filter(
    ([id, items]) => items.length > 0 && !conflicts.some((c) => c.id === id),
  );

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{t('title')}</h2>
        <Button size="sm" variant="outline" onClick={() => void scan()} disabled={scanning}>
          {scanning ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-1.5 h-4 w-4" />
          )}
          {t(scanning ? 'scanning' : 'scan')}
        </Button>
      </div>

      {readFailed && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {t('readFailed')}
        </p>
      )}

      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : (
        !readFailed &&
        conflicts.length === 0 &&
        leftovers.length === 0 && <p className="text-sm text-muted-foreground">{t('noConflicts')}</p>
      )}

      {conflicts.map((c) => {
        const groups = formatMentions(c);
        const busy = busyId === c.id;
        const left = skipped[c.id] ?? [];
        return (
          <div
            key={c.id}
            className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
          >
            <p className="font-medium">{t('mismatch', { product: c.product_name })}</p>
            <p className="text-xs">
              {groups
                .map((g) => `${tRoot(priceSourceLabelKey(g.source))} ${g.prices.map(formatPrice).join(' / ')}`)
                .join(' · ')}
            </p>
            {otherFor === c.id ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs">
                  {t('priceLabel')}
                  <Input
                    inputMode="decimal"
                    value={otherValue}
                    onChange={(e) => setOtherValue(e.target.value)}
                    className="mt-1 h-8 w-32"
                  />
                </label>
                <Button
                  size="sm"
                  disabled={busy || parsePriceInput(otherValue) == null}
                  onClick={() => {
                    const price = parsePriceInput(otherValue);
                    if (price != null) void act(c, { action: 'set_price', price });
                  }}
                >
                  {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {t('apply')}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOtherFor(null)}>
                  {t('cancel')}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {c.product_price != null && (
                  <Button size="sm" disabled={busy} onClick={() => void act(c, { action: 'use_products' })}>
                    {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                    {t('useAll', { price: formatPrice(c.product_price) })}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setOtherFor(c.id);
                    setOtherValue('');
                  }}
                >
                  {t('chooseOther')}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(c, { action: 'ignore' })}>
                  {t('ignore')}
                </Button>
              </div>
            )}
            {left.length > 0 && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-300">
                {skippedText(left, c.product_name)}
              </p>
            )}
          </div>
        );
      })}

      {leftovers.map(([id, items]) => (
        <p key={id} role="alert" className="text-xs text-red-700 dark:text-red-300">
          {skippedText(items, namesRef.current.get(id) ?? '')}
        </p>
      ))}
    </section>
  );
}
