'use client'

import { useEffect, useState, type ReactNode } from 'react'
import {
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flame,
  Info,
  Laptop,
  MapPin,
  Monitor,
  Smartphone,
  Tablet,
  UserRound,
  Users,
} from 'lucide-react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Skeleton } from '@/components/dashboard/skeleton'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { HotVisitor, VisitOrigin, VisitSession, VisitorLead, VisitorsReport } from '@/lib/site-tracking/types'
import { cn } from '@/lib/utils'
import { formatSeconds } from './format'
import { SectionError } from './section-error'
import { VisitTimeline } from './visit-timeline'
import { countryName, limaDayKey, limaShortDate, limaTime, returnsCount } from './visitors-format'

const POLL_MS = 30_000

type State =
  | { key: string; kind: 'ok'; data: VisitorsReport }
  | { key: string; kind: 'error' }
  | { key: string; kind: 'forbidden' }

/** Polls the visitor log every 30 s while the tab is visible; keeps the last good data on a failed poll. */
function useVisitorsReport(from: string, to: string, page: number) {
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState<State | null>(null)
  const key = `${from}|${to}|${page}`

  useEffect(() => {
    let alive = true
    const params = new URLSearchParams({ from, to, page: String(page) })
    const keepOk = (prev: State | null): State => (prev?.kind === 'ok' && prev.key === key ? prev : { key, kind: 'error' })
    fetch(`/api/tracking-solmit/visitors?${params.toString()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive) return
        if (res.status === 403) return setState({ key, kind: 'forbidden' })
        if (!res.ok) return setState(keepOk)
        const data = (await res.json()) as VisitorsReport
        if (alive) setState({ key, kind: 'ok', data })
      })
      .catch(() => {
        if (alive) setState(keepOk)
      })
    return () => {
      alive = false
    }
  }, [from, to, page, key, nonce])

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNonce((n) => n + 1)
    }, POLL_MS)
    return () => window.clearInterval(id)
  }, [])

  return { state, key }
}

function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cn('relative flex size-2 shrink-0', className)} aria-hidden>
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-status-good opacity-60 motion-reduce:animate-none" />
      <span className="relative inline-flex size-2 rounded-full bg-status-good" />
    </span>
  )
}

function Kpi({ label, info, value, live }: { label: string; info: string; value: string; live?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {live ? <LiveDot /> : null}
        <span className="truncate">{label}</span>
        <Tooltip>
          <TooltipTrigger
            className="inline-flex shrink-0 rounded-full text-muted-foreground/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label={info}
          >
            <Info className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{info}</TooltipContent>
        </Tooltip>
      </div>
      <p className="text-xl leading-none font-semibold tracking-tight text-foreground tabular-nums">{value}</p>
    </div>
  )
}

function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warm' | 'primary' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        tone === 'good' && 'bg-status-good/12 text-status-good',
        tone === 'warm' && 'bg-status-warning/15 text-status-warning',
        tone === 'primary' && 'bg-primary/10 text-primary',
        tone === 'neutral' && 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

function DeviceLabel({ device, browser, os }: { device: string | null; browser: string | null; os: string | null }) {
  const devices = useTranslations('TrackingSolmit.sources.devices')
  const t = useTranslations('TrackingSolmit.visitors')
  const Icon = device === 'mobile' ? Smartphone : device === 'tablet' ? Tablet : device === 'desktop' ? Monitor : Laptop
  const deviceLabel =
    device === 'mobile' || device === 'tablet' || device === 'desktop' ? devices(device) : (device ?? '')
  const browserLabel = !browser || browser === 'other' ? t('otherBrowser') : browser
  const osLabel = !os || os === 'other' ? t('otherOs') : os
  return (
    <span className="inline-flex min-w-0 items-center gap-1" title={deviceLabel}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="sr-only">{deviceLabel}</span>
      <span className="truncate">
        {browserLabel} · {osLabel}
      </span>
    </span>
  )
}

function placeOf(city: string | null, country: string | null, locale: string): string | null {
  const parts = [city, countryName(country, locale)].filter((p): p is string => !!p)
  return parts.length > 0 ? parts.join(', ') : null
}

function OriginChip({ origin }: { origin: VisitOrigin }) {
  const t = useTranslations('TrackingSolmit.visitors.origin')
  const kind = t(origin.kind)
  return (
    <Chip tone={origin.kind === 'campaign' ? 'primary' : 'neutral'}>
      <span className="max-w-[12rem] truncate">{origin.label ? `${kind} · ${origin.label}` : kind}</span>
    </Chip>
  )
}

function LeadBadge({ lead, onOpenContact }: { lead: VisitorLead; onOpenContact: (contactId: string) => void }) {
  const t = useTranslations('TrackingSolmit.visitors')
  const body = (
    <>
      <UserRound className="size-3.5 shrink-0" aria-hidden />
      <span className="max-w-[10rem] truncate">{lead.name}</span>
    </>
  )
  const cls =
    'inline-flex shrink-0 items-center gap-1 rounded-full bg-status-good/12 px-2.5 py-1 text-xs font-medium text-status-good'
  if (!lead.contactId) {
    return (
      <span className={cls} title={t('leadNoContact')}>
        {body}
      </span>
    )
  }
  const contactId = lead.contactId
  return (
    <button
      type="button"
      onClick={() => onOpenContact(contactId)}
      className={cn(cls, 'transition-colors hover:bg-status-good/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none')}
      aria-label={t('openContact', { name: lead.name })}
    >
      {body}
    </button>
  )
}

function SessionItem({
  s,
  open,
  onToggle,
  showDate,
  onOpenContact,
}: {
  s: VisitSession
  open: boolean
  onToggle: () => void
  showDate: boolean
  onOpenContact: (contactId: string) => void
}) {
  const t = useTranslations('TrackingSolmit.visitors')
  const locale = useLocale()
  const place = placeOf(s.city, s.country, locale)
  const returns = returnsCount(s.visitorSessions)
  const panelId = `visit-${s.id}`

  return (
    <li className="flex flex-col">
      <div className="flex flex-wrap items-start gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          title={t('showTimeline')}
          className="flex min-w-[15rem] flex-1 items-start gap-2 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronDown
            className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
            aria-hidden
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              {s.online ? <LiveDot /> : null}
              <span className="font-medium tabular-nums text-foreground">
                {limaTime(s.startedAt, locale)} → {s.online ? t('now') : limaTime(s.lastSeenAt, locale)}
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">{formatSeconds(s.durationS)}</span>
              {showDate ? (
                <span className="text-[11px] text-muted-foreground capitalize">{limaShortDate(s.startedAt, locale)}</span>
              ) : null}
              {s.online ? <Chip tone="good">{t('online')}</Chip> : null}
            </span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{place ?? t('unknownPlace')}</span>
              </span>
              <span className="font-mono text-[11px] break-all">{s.ip ?? t('noIp')}</span>
              <DeviceLabel device={s.device} browser={s.browser} os={s.os} />
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              <OriginChip origin={s.origin} />
              <Chip>{t('pages', { count: s.pagesCount })}</Chip>
              <Chip>{t('clicks', { count: s.clicksCount })}</Chip>
              {s.chatOpened ? (
                <Chip tone="good">
                  <Bot className="size-3" aria-hidden />
                  {t('bot')}
                </Chip>
              ) : null}
              {returns > 0 ? (
                <Chip tone="warm">
                  <Flame className="size-3" aria-hidden />
                  {t('returned', { count: returns })}
                </Chip>
              ) : null}
            </span>
          </span>
        </button>
        {s.lead ? <LeadBadge lead={s.lead} onOpenContact={onOpenContact} /> : null}
      </div>
      {open ? (
        <div id={panelId} className="border-t border-border/60 bg-muted/20 px-3 py-3 sm:pl-9">
          <VisitTimeline sessionId={s.id} refreshKey={s.lastSeenAt} />
        </div>
      ) : null}
    </li>
  )
}

function HotList({ hot }: { hot: HotVisitor[] }) {
  const t = useTranslations('TrackingSolmit.visitors.hot')
  const locale = useLocale()
  const [openId, setOpenId] = useState<string | null>(null)

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Flame className="size-4 text-status-warning" aria-hidden />
          {t('title')}
        </h3>
        <p className="text-[11px] text-muted-foreground">{t('description')}</p>
      </div>
      {hot.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">
          {hot.map((v) => {
            const open = openId === v.visitorId
            const place = placeOf(v.city, v.country, locale)
            return (
              <li key={v.visitorId} className="flex flex-col gap-1.5 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone="warm">
                    <Flame className="size-3" aria-hidden />
                    {t('visits', { count: v.sessions })}
                  </Chip>
                  {v.chatOpened ? (
                    <Chip tone="good">
                      <Bot className="size-3" aria-hidden />
                      {t('openedBot')}
                    </Chip>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  {place ? (
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <MapPin className="size-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{place}</span>
                    </span>
                  ) : null}
                  <DeviceLabel device={v.device} browser={v.browser} os={v.os} />
                </div>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {t('lastSeen', { date: limaShortDate(v.lastSeenAt, locale), time: limaTime(v.lastSeenAt, locale) })}
                </p>
                {v.lastSessionId ? (
                  <button
                    type="button"
                    onClick={() => setOpenId(open ? null : v.visitorId)}
                    aria-expanded={open}
                    className="inline-flex w-fit items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
                    {t('showLast')}
                  </button>
                ) : null}
                {open && v.lastSessionId ? (
                  <div className="mt-1 rounded-md bg-muted/30 px-2 py-2">
                    <VisitTimeline sessionId={v.lastSessionId} refreshKey={v.lastSeenAt} />
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function SectionSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[66px] rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-[280px] rounded-lg" />
    </div>
  )
}

/**
 * "Visitantes (registro propio)": the site's own per-visitor log — real
 * time, to the second, independent of Google Analytics. Remount it (key)
 * when the range changes so paging starts over.
 */
export function VisitorsSection({
  from,
  to,
  onOpenContact,
}: {
  from: string
  to: string
  onOpenContact: (contactId: string) => void
}) {
  const t = useTranslations('TrackingSolmit.visitors')
  const format = useFormatter()
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)
  const { state, key } = useVisitorsReport(from, to, page)

  if (state?.kind === 'forbidden') return null

  const data = state?.kind === 'ok' ? state.data : null
  const stale = state?.kind === 'ok' && state.key !== key
  const num = (n: number) => format.number(n, { maximumFractionDigits: 0 })
  const totalPages = data ? Math.max(1, Math.ceil(data.sessions.total / data.sessions.pageSize)) : 1
  const rows = data?.sessions.rows ?? []
  const multiDay = data ? data.range.days > 1 || new Set(rows.map((r) => limaDayKey(r.startedAt))).size > 1 : false

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Users className="size-4 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription className="flex flex-col gap-1">
          <span>{t('description')}</span>
          <span className="inline-flex items-center gap-1.5 text-[11px]">
            <LiveDot />
            {t('liveHint')}
          </span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!data ? (
          state?.kind === 'error' ? (
            <SectionError hint={t('loadError')} />
          ) : (
            <SectionSkeleton />
          )
        ) : (
          <div className={cn('flex flex-col gap-4 transition-opacity', stale && 'opacity-60')}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Kpi
                label={t('kpi.onlineNow')}
                info={t('kpi.onlineNowInfo')}
                value={num(data.kpis.onlineNow)}
                live={data.kpis.onlineNow > 0}
              />
              <Kpi label={t('kpi.visitors')} info={t('kpi.visitorsInfo')} value={num(data.kpis.visitors)} />
              <Kpi label={t('kpi.sessions')} info={t('kpi.sessionsInfo')} value={num(data.kpis.sessions)} />
              <Kpi
                label={t('kpi.avgDuration')}
                info={t('kpi.avgDurationInfo')}
                value={data.kpis.sessions > 0 ? formatSeconds(data.kpis.avgDurationS) : t('kpi.none')}
              />
              <Kpi
                label={t('kpi.chatRate')}
                info={t('kpi.chatRateInfo')}
                value={
                  data.kpis.chatRate == null
                    ? t('kpi.none')
                    : format.number(data.kpis.chatRate, { style: 'percent', maximumFractionDigits: 0 })
                }
              />
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <div className="flex min-w-0 flex-col gap-2 xl:col-span-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium text-foreground">{t('sessionsTitle')}</h3>
                  <span className="text-xs text-muted-foreground">{t('sessionsCount', { count: data.sessions.total })}</span>
                </div>
                {rows.length === 0 ? (
                  <EmptyState icon={Users} title={t('empty')} hint={t('emptyHint')} />
                ) : (
                  <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">
                    {rows.map((s) => (
                      <SessionItem
                        key={s.id}
                        s={s}
                        open={openId === s.id}
                        onToggle={() => setOpenId((cur) => (cur === s.id ? null : s.id))}
                        showDate={multiDay}
                        onOpenContact={onOpenContact}
                      />
                    ))}
                  </ul>
                )}
                {totalPages > 1 ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page <= 1}
                    >
                      <ChevronLeft className="size-4" aria-hidden />
                      {t('prev')}
                    </Button>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {t('pageOf', { page, pages: totalPages })}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page >= totalPages}
                    >
                      {t('next')}
                      <ChevronRight className="size-4" aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </div>
              <HotList hot={data.hot} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
