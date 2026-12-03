'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, XCircle } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { parseEmbeddedSignupMessage } from '@/lib/whatsapp/embedded-signup-message';

// Public ids only (the app id and the Embedded Signup configuration id are
// both visible in Meta's popup URL anyway). Referenced as literal
// `process.env.NEXT_PUBLIC_*` so Next inlines them at build time. The app
// secret never reaches the browser: the code is exchanged server-side.
const APP_ID = process.env.NEXT_PUBLIC_META_APP_ID?.trim() ?? '';
const CONFIG_ID = process.env.NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID?.trim() ?? '';

/** Both NEXT_PUBLIC_* Embedded Signup variables are set. */
export const QUICK_CONNECT_AVAILABLE = Boolean(APP_ID && CONFIG_ID);

const SDK_SRC = 'https://connect.facebook.net/es_LA/sdk.js';
const SDK_SCRIPT_ID = 'facebook-jssdk';
const GRAPH_VERSION = 'v22.0';

type FbLoginResponse = { authResponse?: { code?: string } | null; status?: string };
type FacebookSdk = {
  init: (params: { appId: string; version: string; xfbml?: boolean }) => void;
  login: (callback: (response: FbLoginResponse) => void, options: Record<string, unknown>) => void;
};
type FbWindow = Window & { FB?: FacebookSdk; fbAsyncInit?: () => void };

// Covers the case where neither onload/fbAsyncInit nor onerror ever fires.
const SDK_LOAD_TIMEOUT_MS = 20000;

// One load per page, shared by every mount (React Strict Mode mounts twice).
// Reset on failure so a later mount retries.
let sdkPromise: Promise<FacebookSdk> | null = null;

/**
 * Loads Meta's JS SDK. Called when the button mounts (it only mounts when
 * quick connect is available and its tab is visible), NOT on click: the
 * click handler must call FB.login synchronously, with no await before it,
 * or popup blockers (Brave, Safari) block Meta's window.
 * Rejects when the script fails to load (offline, ad/tracker blocker).
 */
function loadFacebookSdk(): Promise<FacebookSdk> {
  if (sdkPromise) return sdkPromise;
  const w = window as FbWindow;
  sdkPromise = new Promise<FacebookSdk>((resolve, reject) => {
    if (w.FB) {
      resolve(w.FB);
      return;
    }
    const fail = (message: string) => {
      document.getElementById(SDK_SCRIPT_ID)?.remove();
      reject(new Error(message));
    };
    const timer = window.setTimeout(() => fail('Facebook SDK load timed out'), SDK_LOAD_TIMEOUT_MS);
    w.fbAsyncInit = () => {
      window.clearTimeout(timer);
      if (!w.FB) {
        fail('Facebook SDK did not initialize');
        return;
      }
      w.FB.init({ appId: APP_ID, version: GRAPH_VERSION, xfbml: false });
      resolve(w.FB);
    };
    if (document.getElementById(SDK_SCRIPT_ID)) return; // already loading
    const script = document.createElement('script');
    script.id = SDK_SCRIPT_ID;
    script.src = SDK_SRC;
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => {
      window.clearTimeout(timer);
      fail('Facebook SDK failed to load');
    };
    document.body.appendChild(script);
  }).catch((err: unknown) => {
    sdkPromise = null;
    throw err;
  });
  return sdkPromise;
}

export type Step = 'idle' | 'connecting' | 'choosing' | 'pin' | 'done';

/**
 * The flow holds state that unmounting would lose: Meta's popup is open,
 * a number must be picked (the pending session lives server-side for a
 * few minutes only) or a PIN must be entered.
 */
export function isQuickFlowActive(step: Step, submitting: boolean): boolean {
  return submitting || step === 'connecting' || step === 'choosing' || step === 'pin';
}

/** The main button starts a new flow only from idle/done, once the SDK is ready. */
export function canStartQuickConnect(step: Step, submitting: boolean, sdkReady: boolean): boolean {
  return sdkReady && !isQuickFlowActive(step, submitting);
}
type PhoneChoice = { id: string; display_phone_number: string; verified_name: string };
type FinishHints = { wabaId: string | null; phoneNumberId: string | null };
type ApiBody = Record<string, unknown>;

async function postJson(url: string, body: ApiBody): Promise<{ ok: boolean; data: ApiBody }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as ApiBody;
  return { ok: res.ok, data };
}

function errorText(data: ApiBody, fallback: string): string {
  return typeof data.error === 'string' && data.error ? data.error : fallback;
}

type SdkStatus = 'loading' | 'ready' | 'failed';

export function ConnectWhatsAppButton({
  onConnected,
  hasExistingConnection = false,
  onFlowActiveChange,
}: {
  onConnected: () => void;
  /** Shows the "this replaces the current connection" warning while idle. */
  hasExistingConnection?: boolean;
  /**
   * Reports `isQuickFlowActive` so the parent can keep this component
   * mounted (tab switch) while a flow is in progress.
   */
  onFlowActiveChange?: (active: boolean) => void;
}) {
  const t = useTranslations('Settings.whatsapp');
  const [step, setStep] = useState<Step>('idle');
  const [sdkStatus, setSdkStatus] = useState<SdkStatus>('loading');
  const fbRef = useRef<FacebookSdk | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [phoneNumbers, setPhoneNumbers] = useState<PhoneChoice[]>([]);
  const [chosenPhoneId, setChosenPhoneId] = useState('');
  const [pin, setPin] = useState('');
  // Hints from the popup's last FINISH / FINISH_ONLY_WABA event. Only hints:
  // the server re-discovers the WABA and number and checks them.
  const hintsRef = useRef<FinishHints>({ wabaId: null, phoneNumberId: null });
  const popupErrorRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    if (!QUICK_CONNECT_AVAILABLE) return;
    function onMessage(event: MessageEvent) {
      const parsed = parseEmbeddedSignupMessage(event.origin, event.data);
      if (!parsed) return;
      if (parsed.kind === 'finish') {
        hintsRef.current = { wabaId: parsed.wabaId, phoneNumberId: parsed.phoneNumberId };
      } else if (parsed.kind === 'error') {
        popupErrorRef.current = parsed.message;
      }
    }
    window.addEventListener('message', onMessage);
    // Preload the SDK now so the click can open Meta's popup synchronously.
    loadFacebookSdk().then(
      (fb) => {
        if (!mountedRef.current) return;
        fbRef.current = fb;
        setSdkStatus('ready');
      },
      () => {
        if (mountedRef.current) setSdkStatus('failed');
      },
    );
    return () => {
      mountedRef.current = false;
      window.removeEventListener('message', onMessage);
    };
  }, []);

  const flowActive = isQuickFlowActive(step, submitting);
  useEffect(() => {
    if (!QUICK_CONNECT_AVAILABLE) return;
    onFlowActiveChange?.(flowActive);
    return () => onFlowActiveChange?.(false);
  }, [flowActive, onFlowActiveChange]);

  if (!QUICK_CONNECT_AVAILABLE) return null;

  const busy = step === 'connecting' || submitting;
  const sdkReady = sdkStatus === 'ready';

  function finishConnected() {
    toast.success(t('oneClickSuccess'));
    setStep('done');
    setPin('');
    setPhoneNumbers([]);
    onConnected();
  }

  /** Shared handling for both calls to /embedded-signup/complete. */
  function handleCompleteResult(ok: boolean, data: ApiBody, fromStep: Step) {
    if (!ok) {
      toast.error(errorText(data, t('oneClickFailed')), { duration: 10000 });
      // The server keeps the pending session after a failed save, so while
      // choosing the user can still pick another number — unless the
      // session itself is gone.
      const sessionGone = data.reason === 'session_expired' || data.reason === 'code_required';
      setStep(fromStep === 'choosing' && !sessionGone ? 'choosing' : 'idle');
      return;
    }
    if (data.needs_phone_choice === true && Array.isArray(data.phone_numbers)) {
      const numbers = data.phone_numbers as PhoneChoice[];
      setPhoneNumbers(numbers);
      setChosenPhoneId(numbers[0]?.id ?? '');
      setStep('choosing');
      return;
    }
    if (data.pin_required === true) {
      // Saved, but the number already has a two-step PIN we don't know.
      setPin('');
      setStep('pin');
      onConnected();
      return;
    }
    if (data.registered === false && typeof data.registration_error === 'string') {
      // Saved but not live: the registration status card explains it and
      // offers a retry, same as the manual save.
      toast.error(t('savedButRegistrationFailed', { error: data.registration_error }), {
        duration: 12000,
      });
      setStep('idle');
      onConnected();
      return;
    }
    finishConnected();
  }

  async function submitCode(code: string) {
    const { wabaId, phoneNumberId } = hintsRef.current;
    try {
      const { ok, data } = await postJson('/api/whatsapp/embedded-signup/complete', {
        code,
        ...(wabaId ? { waba_id: wabaId } : {}),
        ...(phoneNumberId ? { phone_number_id: phoneNumberId } : {}),
      });
      if (!mountedRef.current) return;
      handleCompleteResult(ok, data, 'connecting');
    } catch {
      if (!mountedRef.current) return;
      toast.error(t('oneClickFailed'));
      setStep('idle');
    }
  }

  // Synchronous on purpose: FB.login must run inside the click itself, with
  // no await before it, or popup blockers (Brave, Safari) block Meta's window.
  function handleConnect() {
    const fb = fbRef.current;
    if (flowActive || !fb) return;
    setStep('connecting');
    hintsRef.current = { wabaId: null, phoneNumberId: null };
    popupErrorRef.current = null;

    // The SDK rejects async callbacks, so this one stays synchronous.
    fb.login(
      (response) => {
        if (!mountedRef.current) return;
        const code = response.authResponse?.code;
        if (!code) {
          // Closed or cancelled: nothing was sent to the server.
          if (popupErrorRef.current) {
            toast.error(t('oneClickFailed'), { description: popupErrorRef.current });
          } else {
            toast(t('oneClickCancelled'));
          }
          setStep('idle');
          return;
        }
        void submitCode(code);
      },
      {
        config_id: CONFIG_ID,
        response_type: 'code',
        override_default_response_type: true,
        extras: { sessionInfoVersion: '3' },
      },
    );
  }

  async function handleChooseNumber() {
    if (!chosenPhoneId || busy) return;
    setSubmitting(true);
    try {
      const { ok, data } = await postJson('/api/whatsapp/embedded-signup/complete', {
        phone_number_id: chosenPhoneId,
      });
      if (!mountedRef.current) return;
      handleCompleteResult(ok, data, 'choosing');
    } catch {
      if (mountedRef.current) toast.error(t('oneClickFailed'));
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  }

  async function handleSubmitPin() {
    if (pin.length !== 6 || busy) return;
    setSubmitting(true);
    try {
      const { ok, data } = await postJson('/api/whatsapp/embedded-signup/pin', { pin });
      if (!mountedRef.current) return;
      if (ok && data.success === true) {
        finishConnected();
      } else {
        toast.error(errorText(data, t('oneClickFailed')), { duration: 10000 });
      }
    } catch {
      if (mountedRef.current) toast.error(t('oneClickFailed'));
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  }

  const choiceLabel = (n: PhoneChoice) =>
    n.verified_name ? `${n.verified_name} — ${n.display_phone_number}` : n.display_phone_number;
  const chosen = phoneNumbers.find((n) => n.id === chosenPhoneId);

  return (
    <div className="space-y-4">
      {hasExistingConnection && (step === 'idle' || step === 'connecting') && (
        <Alert className="bg-amber-950/30 border-amber-700/50">
          <div className="flex items-start gap-2">
            <AlertTriangle className="size-4 text-amber-400 mt-0.5 shrink-0" />
            <AlertDescription className="text-amber-100/80 text-sm">
              {t('quickReconnectWarning')}
            </AlertDescription>
          </div>
        </Alert>
      )}
      <div className="flex flex-col gap-4 rounded-lg border border-border p-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <MessageCircle className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{t('oneClickTitle')}</p>
            <p className="text-xs text-muted-foreground">{t('oneClickDesc')}</p>
          </div>
        </div>
        <Button
          onClick={handleConnect}
          // Disabled until the SDK is loaded, so the click can call FB.login
          // directly, and while a flow is in progress (choosing / PIN): a new
          // popup would replace the pending choice mid-way.
          disabled={!canStartQuickConnect(step, submitting, sdkReady)}
          className="w-full bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto"
        >
          {step === 'connecting' ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              {t('oneClickConnecting')}
            </>
          ) : (
            <>
              {sdkStatus === 'loading' && <Loader2 className="size-4 animate-spin" />}
              {t('oneClickButton')}
            </>
          )}
        </Button>
      </div>

      {sdkStatus === 'failed' && (
        <p role="alert" className="flex items-start gap-2 text-sm text-red-400">
          <XCircle className="size-4 mt-0.5 shrink-0" />
          {t('oneClickSdkFailed')}
        </p>
      )}

      {step === 'choosing' && phoneNumbers.length > 0 && (
        <div className="space-y-2 rounded-lg border border-border p-4">
          <Label className="text-foreground">{t('chooseNumberTitle')}</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select
              value={chosenPhoneId}
              onValueChange={(v) => setChosenPhoneId(v ? String(v) : '')}
              disabled={busy}
            >
              <SelectTrigger className="w-full min-w-0 sm:flex-1" aria-label={t('chooseNumberTitle')}>
                <SelectValue>{chosen ? choiceLabel(chosen) : ''}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {phoneNumbers.map((n) => (
                  <SelectItem key={n.id} value={n.id}>
                    {choiceLabel(n)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              onClick={() => void handleChooseNumber()}
              disabled={busy || !chosenPhoneId}
              className="w-full sm:w-auto"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              {t('chooseNumberConfirm')}
            </Button>
          </div>
        </div>
      )}

      {step === 'pin' && (
        <div className="space-y-2 rounded-lg border border-amber-700/50 bg-amber-950/20 p-4">
          <Label className="text-foreground leading-relaxed">{t('pinRequiredTitle')}</Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder={t('pinPlaceholder')}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={submitting}
              className="bg-muted border-border text-foreground tracking-widest sm:max-w-40"
            />
            <Button
              onClick={() => void handleSubmitPin()}
              disabled={busy || pin.length !== 6}
              className="w-full sm:w-auto"
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              {t('pinRequiredSubmit')}
            </Button>
          </div>
        </div>
      )}

      {step === 'done' && (
        <p className="flex items-center gap-2 text-sm text-emerald-500">
          <CheckCircle2 className="size-4 shrink-0" />
          {t('oneClickSuccess')}
        </p>
      )}
    </div>
  );
}
