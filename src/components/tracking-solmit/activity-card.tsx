'use client'

import { useEffect, useState } from 'react'
import { Activity, Info, Laptop, Monitor, Smartphone, Tablet } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { eventLabelKey } from '@/lib/tracking-solmit/activity'
import type { HistoryEvent, HistorySection, LiveActivity, LiveRow } from '@/lib/tracking-solmit/types'
import { cn } from '@/lib/utils'
import { DEVICE_ORDER, LINK_TYPES, seriesKeyLabel } from './format'
import { SectionError } from './section-error'

const LIVE_POLL_MS = 60_000

type LiveState = { kind: 'loading' } | { kind: 'ok'; data: LiveActivity } | { kind: 'error' }

/** Polls the live endpoint every minute while the tab is visible. */
function useLiveActivity(): LiveState {
  const [state, setState] = useState<LiveState>({ kind: 'loading' })

  useEffect(() => {
    let alive = true
    const load = () => {
      fetch('/api/tracking-solmit/live', { cache: 'no-store' })
        .then(async (res) => {
          if (!alive) return
          if (!res.ok) return setState((prev) => (prev.kind === 'ok' ? prev : { kind: 'error' }))
          const data = (await res.json()) as LiveActivity
          if (alive) setState({ kind: 'ok', data })
        })
        .catch(() => {
          if (alive) setState((prev) => (prev.kind === 'ok' ? prev : { kind: 'error' }))
        })
    }
    load()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, LIVE_POLL_MS)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  return state
}

function DeviceIcon({ device }: { device: string | null }) {
  const t = useTranslations('TrackingSolmit.sources.devices')
  const known = device && (DEVICE_ORDER as readonly string[]).includes(device)
  const Icon = device === 'mobile' ? Smartphone : device === 'tablet' ? Tablet : device === 'desktop' ? Monitor : Laptop
  const label = known ? t(device as 'desktop') : (device ?? '')
  return (
    <span title={label} className="inline-flex shrink-0 items-center text-muted-foreground">
      <Icon className="size-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function EventBadge({ event }: { event: string }) {
  const t = useTranslations('TrackingSolmit.activity.events')
  const key = eventLabelKey(event)
  const strong = event === 'generate_lead' || event === 'start_chat'
  const click = event === 'click_link'
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        strong
          ? 'bg-status-good/12 text-status-good'
          : click
            ? 'bg-primary/10 text-primary'
            : 'bg-muted text-muted-foreground',
      )}
    >
      {t(key as 'other')}
    </span>
  )
}

function LiveList({ state }: { state: LiveState }) {
  const t = useTranslations('TrackingSolmit.activity')
  if (state.kind === 'loading') {
    return <div className="h-24 animate-pulse rounded-lg bg-muted/50" aria-busy />
  }
  if (state.kind === 'error') return <SectionError hint={t('liveError')} />
  const rows: LiveRow[] = state.data.rows
  if (rows.length === 0) return <EmptyState icon={Activity} title={t('liveEmpty')} />
  return (
    <ul className="relative flex max-h-[360px] flex-col divide-y divide-border/60 overflow-y-auto scrollbar-none rounded-lg border border-border">
      {rows.map((r, i) => (
        <li key={`${r.minutesAgo}-${r.event}-${r.device}-${r.city}-${i}`} className="flex items-center gap-2 px-3 py-2 text-sm">
          <span className="w-11 shrink-0 font-medium tabular-nums text-foreground">{r.time}</span>
          <EventBadge event={r.event} />
          {r.count > 1 ? <span className="text-xs tabular-nums text-muted-foreground">×{r.count}</span> : null}
          <span className="ml-auto flex min-w-0 items-center gap-2">
            <span className="truncate text-xs text-muted-foreground">{r.city ?? t('unknownCity')}</span>
            <DeviceIcon device={r.device} />
          </span>
        </li>
      ))}
    </ul>
  )
}

function HistoryLine({ e }: { e: HistoryEvent }) {
  const t = useTranslations('TrackingSolmit.activity')
  const types = useTranslations('TrackingSolmit.clicks.types')
  const home = useTranslations('TrackingSolmit.pages')('home')
  const page = !e.pagePath || e.pagePath === '/' ? home : e.pagePath

  let text: string
  let detail: string | null = null
  if (e.event === 'click_link') {
    text = t('clickOn', { text: e.linkText ?? '—' })
    const type = e.linkType && (LINK_TYPES as readonly string[]).includes(e.linkType) ? types(e.linkType as 'interno') : e.linkType
    detail = [e.linkSection, type].filter(Boolean).join(' · ') || null
  } else if (e.event === 'session_start') {
    text = t('enteredOn', { page })
  } else if (e.event === 'page_view') {
    text = t('viewedPage', { page })
  } else {
    text = t(`events.${eventLabelKey(e.event)}` as 'events.other')
    detail = page
  }

  return (
    <li className="flex items-start gap-2 px-3 py-2 text-sm">
      <span className="w-11 shrink-0 pt-px font-medium tabular-nums text-foreground">{e.time}</span>
      <span className="min-w-0 flex-1">
        <span className="break-words text-foreground">{text}</span>
        {e.count > 1 ? <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">×{e.count}</span> : null}
        {detail ? <span className="block text-xs break-words text-muted-foreground">{detail}</span> : null}
      </span>
      <span className="flex shrink-0 items-center gap-2 pt-px">
        <span className="max-w-[7rem] truncate text-xs text-muted-foreground">{e.city ?? t('unknownCity')}</span>
        <DeviceIcon device={e.device} />
      </span>
    </li>
  )
}

function HistoryList({ history, failed }: { history: HistorySection | null; failed: boolean }) {
  const t = useTranslations('TrackingSolmit.activity')
  const locale = useLocale()
  if (failed) return <SectionError />
  if (!history || history.total === 0) return <EmptyState icon={Activity} title={t('historyEmpty')} />
  return (
    <div className="relative flex max-h-[360px] flex-col gap-3 overflow-y-auto scrollbar-none">
      {history.days.map((d) => (
        <section key={d.day}>
          <h4 className="sticky top-0 z-10 bg-card py-1 text-xs font-semibold text-muted-foreground capitalize">
            {seriesKeyLabel(d.day, 'day', locale, true)}
          </h4>
          <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">
            {d.events.map((e, i) => (
              <HistoryLine key={`${e.key}-${e.event}-${i}`} e={e} />
            ))}
          </ul>
        </section>
      ))}
      {history.truncated ? (
        <p className="text-[11px] text-muted-foreground">{t('historyTruncated', { count: history.total })}</p>
      ) : null}
    </div>
  )
}

/** "Actividad reciente": live last-30-min feed + per-minute history of the selected period. */
export function ActivityCard({ history, historyFailed }: { history: HistorySection | null; historyFailed: boolean }) {
  const t = useTranslations('TrackingSolmit.activity')
  const live = useLiveActivity()

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription className="flex items-start gap-1.5">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{t('description')}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <div>
            <h3 className="text-sm font-medium text-foreground">{t('liveTitle')}</h3>
            <p className="text-[11px] text-muted-foreground">{t('liveHint')}</p>
          </div>
          <LiveList state={live} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <div>
            <h3 className="text-sm font-medium text-foreground">{t('historyTitle')}</h3>
            <p className="text-[11px] text-muted-foreground">{t('historyHint')}</p>
          </div>
          <HistoryList history={history} failed={historyFailed} />
        </div>
      </CardContent>
    </Card>
  )
}
