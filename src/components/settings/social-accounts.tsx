'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Globe, Trash2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';
import { resolveSocialBanner } from './social-accounts-banner';
import {
  SOCIAL_POPUP_CHANNEL,
  SOCIAL_POPUP_FEATURES,
  SOCIAL_POPUP_NAME,
  buildSocialPopupMessage,
  parseSocialPopupMessage,
  type SocialConnectResult,
} from './social-connect-popup';

interface SocialAccountRow {
  id: string;
  platform: 'facebook' | 'instagram';
  name: string;
}

export function SocialAccountsPanel() {
  const t = useTranslations('Settings.social');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { canEditSettings } = useAuth();
  const [accounts, setAccounts] = useState<SocialAccountRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/social/accounts');
      if (!res.ok) {
        // A 403 here means the caller is a viewer/agent — RLS already
        // allows them to read, but this route is admin-gated, same as
        // whatsapp_config. Fail quiet, not with a toast on every load.
        setAccounts([]);
        return;
      }
      const body = (await res.json()) as { accounts: SocialAccountRow[] };
      setAccounts(body.accounts ?? []);
    } catch {
      toast.error(t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const showResult = useCallback(
    (result: SocialConnectResult) => {
      const banner = resolveSocialBanner(result);
      if (!banner) return false;
      if (banner.kind === 'success') {
        toast.success(t(banner.messageKey));
      } else {
        toast.error(t(banner.messageKey), { duration: 12000 });
      }
      return true;
    },
    [t],
  );

  // The CRM window: hear the result from the connect popup.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SOCIAL_POPUP_CHANNEL);
    channel.onmessage = (event: MessageEvent) => {
      const result = parseSocialPopupMessage(event.origin || window.location.origin, window.location.origin, event.data);
      if (!result) return;
      showResult(result);
      void loadAccounts();
    };
    return () => channel.close();
  }, [showResult, loadAccounts]);

  useEffect(() => {
    const result = {
      connected: searchParams.get('connected'),
      error: searchParams.get('error'),
    };
    // Inside the connect popup: report to the CRM window and close.
    if (searchParams.get('popup') === '1') {
      const message = buildSocialPopupMessage(result);
      if (message && typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(SOCIAL_POPUP_CHANNEL);
        channel.postMessage(message);
        channel.close();
        window.close();
      }
    }
    if (!showResult(result)) return;
    router.replace('/settings?tab=social');
  }, [searchParams, router, showResult]);

  function openConnect() {
    const popup = window.open(
      '/api/social/connect?popup=1',
      SOCIAL_POPUP_NAME,
      SOCIAL_POPUP_FEATURES,
    );
    // Popup blocked: fall back to the full-page flow. An API route that
    // redirects to Facebook, not a Next page, so a real navigation is needed.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (!popup) window.location.href = '/api/social/connect';
    else popup.focus();
  }

  async function disconnect(id: string) {
    try {
      const res = await fetch('/api/social/accounts', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        toast.error(t('errorGeneric'));
        return;
      }
      void loadAccounts();
    } catch {
      toast.error(t('errorGeneric'));
    }
  }

  return (
    <div>
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <Card>
        <CardContent className="space-y-3 pt-6">
          {!loading && accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noAccounts')}</p>
          ) : null}
          {accounts.map((account) => (
            <div
              key={account.id}
              className="flex items-center justify-between rounded-lg border p-3"
            >
              <div className="flex items-center gap-2">
                <Globe className="size-4 text-muted-foreground" />
                <span className="text-sm font-medium">{account.name}</span>
              </div>
              {canEditSettings ? (
                <button
                  type="button"
                  onClick={() => void disconnect(account.id)}
                  aria-label={t('disconnect')}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </button>
              ) : null}
            </div>
          ))}
          {canEditSettings ? (
            <button
              type="button"
              onClick={openConnect}
              className={buttonVariants({ variant: 'default' })}
            >
              {t('connectButton')}
            </button>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
