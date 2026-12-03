'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from 'next-intl'

import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/use-auth'
import { canEditSettings } from '@/lib/auth/roles'
import { formatCurrencyPrecise } from '@/lib/currency'
import { canVoid, historyActor, historyAmount, sortPaymentsForHistory, voidErrorInfo } from '@/lib/payments/history'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Payment } from '@/types'

type Row = Payment

/**
 * Historial de pagos de un contacto o de un negocio. Lee con el cliente del
 * usuario (RLS: cualquier miembro puede leer `payments`); anular pasa por
 * la ruta del servidor, solo para admins.
 */
export function PaymentHistory({ contactId, dealId }: { contactId?: string | null; dealId?: string | null }) {
  const t = useTranslations('Payments.history')
  const locale = useLocale()
  const { accountId, accountRole } = useAuth()
  const isAdmin = accountRole ? canEditSettings(accountRole) : false

  // Las filas se guardan junto con el id al que pertenecen: si el id cambia
  // dejan de mostrarse (sin setState síncrono en el efecto).
  const scope = dealId ? `deal:${dealId}` : contactId ? `contact:${contactId}` : null
  const [loaded, setLoaded] = useState<{ scope: string; rows: Row[]; names: Record<string, string> } | null>(null)
  const [failedScope, setFailedScope] = useState<string | null>(null)
  const [toVoid, setToVoid] = useState<Row | null>(null)
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)

  const load = useCallback(async () => {
    if (!accountId || !scope) return
    const mine = ++latest.current
    const supabase = createClient()
    let q = supabase.from('payments').select('*').eq('account_id', accountId)
    q = dealId ? q.eq('deal_id', dealId) : q.eq('contact_id', contactId as string)
    const [pay, prof] = await Promise.all([
      q.order('created_at', { ascending: false }).limit(100),
      supabase.from('profiles').select('user_id, full_name').eq('account_id', accountId),
    ])
    if (mine !== latest.current) return
    if (pay.error) {
      setFailedScope(scope)
      return
    }
    setFailedScope(null)
    const map: Record<string, string> = {}
    for (const p of (prof.data ?? []) as Array<{ user_id: string; full_name: string | null }>) {
      if (p.full_name) map[p.user_id] = p.full_name
    }
    setLoaded({ scope, rows: sortPaymentsForHistory((pay.data ?? []) as Row[]), names: map })
  }, [accountId, scope, contactId, dealId])

  useEffect(() => {
    void load()
    const ref = latest
    return () => {
      ref.current += 1
    }
  }, [load])

  const rows = loaded && loaded.scope === scope ? loaded.rows : null
  const names = loaded && loaded.scope === scope ? loaded.names : {}
  const failed = failedScope !== null && failedScope === scope

  async function doVoid() {
    if (!toVoid) return
    setBusy(true)
    try {
      const res = await fetch(`/api/payments/${toVoid.id}/void`, { method: 'POST' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null
        const info = voidErrorInfo(body?.error)
        toast.error(t(info.key))
        if (info.refresh) {
          setToVoid(null)
          await load()
        }
        return
      }
      toast.success(t('voidDone'))
      setToVoid(null)
      await load()
    } catch {
      toast.error(t('voidFailed'))
    } finally {
      setBusy(false)
    }
  }

  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

  if (!scope) return null
  if (failed) return <p className="text-xs text-muted-foreground">{t('loadFailed')}</p>
  if (rows === null) {
    return (
      <div className="flex items-center justify-center py-4">
        <Loader2 className="size-4 animate-spin text-primary" />
      </div>
    )
  }
  if (rows.length === 0) return null

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/50 p-3">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t('title')}</p>
      <ul className="space-y-2">
        {rows.map((p) => {
          const amount = historyAmount(p)
          const actor = historyActor(p)
          const who = (actor?.userId && names[actor.userId]) || t('someone')
          return (
            <li key={p.id} className="rounded-md border border-border/60 bg-background/40 p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground tabular-nums">
                  {amount == null ? '—' : formatCurrencyPrecise(amount, p.currency)}
                </span>
                <span
                  className={
                    p.status === 'confirmed'
                      ? 'text-primary'
                      : p.status === 'voided' || p.status === 'not_received'
                        ? 'text-red-400'
                        : 'text-muted-foreground'
                  }
                >
                  {t(`status.${p.status}`)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-2 text-muted-foreground">
                {p.method_kind ? <span>{t(`method.${p.method_kind}`)}</span> : null}
                {p.operation_number ? <span>{t('operation', { number: p.operation_number })}</span> : null}
                <span>{date(p.created_at)}</span>
              </div>
              {actor ? (
                <p className="mt-1 text-muted-foreground">
                  {t(actor.kind === 'voided' ? 'voidedBy' : 'confirmedBy', { name: who, date: date(actor.at) })}
                </p>
              ) : null}
              {canVoid(p, isAdmin) ? (
                <div className="mt-1.5">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setToVoid(p)}>
                    {t('void')}
                  </Button>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>

      <Dialog open={toVoid !== null} onOpenChange={(open) => (!open && !busy ? setToVoid(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('voidTitle')}</DialogTitle>
            <DialogDescription>{t('voidConfirm')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setToVoid(null)} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" onClick={doVoid} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('voidAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
