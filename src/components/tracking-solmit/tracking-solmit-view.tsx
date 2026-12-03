'use client'

import './tracking-solmit.css'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ChartNoAxesCombined, Lock, PlugZap } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { ContactDetailView } from '@/components/contacts/contact-detail-view'
import { EmptyState } from '@/components/dashboard/empty-state'
import { Skeleton } from '@/components/dashboard/skeleton'
import { Button } from '@/components/ui/button'
import { limaToday, presetRange, type RangePreset } from '@/lib/tracking-solmit/range'
import type { DateRangeYmd, TrackingReport } from '@/lib/tracking-solmit/types'
import { cn } from '@/lib/utils'
import { ActivityCard } from './activity-card'
import { BotCard } from './bot-card'
import { ClicksCard } from './clicks-card'
import { FunnelCard } from './funnel-card'
import { GeoCard } from './geo-card'
import { KpiGrid, KpiGridSkeleton } from './kpi-grid'
import { PagesCard } from './pages-card'
import { SourcesCard } from './sources-card'
import { TrackingHeader, type Selection } from './tracking-header'
import { VisitorsSection } from './visitors-section'
import { VisitsChart } from './visits-chart'

const POLL_MS = 5 * 60_000

type Result =
  | { rangeKey: string; nonce: number; kind: 'ok'; report: TrackingReport }
  | { rangeKey: string; nonce: number; kind: 'forbidden' | 'not_configured' | 'error' }

function SkeletonPage() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <KpiGridSkeleton />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-[340px] rounded-xl lg:col-span-2" />
        <Skeleton className="h-[340px] rounded-xl" />
      </div>
      <Skeleton className="h-[320px] rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[320px] rounded-xl" />
        <Skeleton className="h-[320px] rounded-xl" />
      </div>
    </div>
  )
}

export function TrackingSolmitView() {
  const t = useTranslations('TrackingSolmit')
  const [selection, setSelection] = useState<Selection>(() => ({
    preset: '30',
    ...presetRange('30', limaToday()),
  }))
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [contactId, setContactId] = useState<string | null>(null)

  const rangeKey = `${selection.from}|${selection.to}`

  useEffect(() => {
    let alive = true
    const params = new URLSearchParams({ from: selection.from, to: selection.to })
    fetch(`/api/tracking-solmit?${params.toString()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive) return
        if (res.status === 403) return setResult({ rangeKey, nonce, kind: 'forbidden' })
        if (res.status === 501) return setResult({ rangeKey, nonce, kind: 'not_configured' })
        if (!res.ok) return setResult({ rangeKey, nonce, kind: 'error' })
        const report = (await res.json()) as TrackingReport
        if (alive) setResult({ rangeKey, nonce, kind: 'ok', report })
      })
      .catch(() => {
        if (alive) setResult({ rangeKey, nonce, kind: 'error' })
      })
    return () => {
      alive = false
    }
  }, [selection.from, selection.to, rangeKey, nonce])

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNonce((n) => n + 1)
    }, POLL_MS)
    return () => window.clearInterval(id)
  }, [])

  const refresh = useCallback(() => setNonce((n) => n + 1), [])
  const onPreset = useCallback((preset: RangePreset) => {
    setSelection({ preset, ...presetRange(preset, limaToday()) })
  }, [])
  const onCustom = useCallback((range: DateRangeYmd) => setSelection({ preset: 'custom', ...range }), [])

  const settled = result?.rangeKey === rangeKey && result.nonce === nonce
  const report = result?.kind === 'ok' ? result.report : null
  const stale = !!report && result?.rangeKey !== rangeKey

  if (result?.kind === 'forbidden') {
    return <EmptyState icon={Lock} title={t('forbidden')} className="py-24" />
  }

  const failed = new Set(report?.failed.map((f) => f.section) ?? [])
  const gaFailed = failed.has('ga')

  return (
    <div className="ts-root flex flex-col gap-5">
      <TrackingHeader
        selection={selection}
        onPreset={onPreset}
        onCustom={onCustom}
        liveUsers={report?.realtime?.activeUsers ?? null}
        generatedAt={report?.generatedAt ?? null}
        refreshing={!settled}
        onRefresh={refresh}
      />

      {result?.kind === 'not_configured' ? (
        <div className="flex flex-col gap-4">
          <EmptyState icon={PlugZap} title={t('notConfigured')} hint={t('notConfiguredHint')} className="py-16" />
          {/* The own visitor log does not depend on Google Analytics. */}
          <VisitorsSection key={rangeKey} from={selection.from} to={selection.to} onOpenContact={setContactId} />
        </div>
      ) : result?.kind === 'error' && !report ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-3 py-16">
            <EmptyState icon={AlertTriangle} title={t('loadError')} className="w-full" />
            <Button variant="outline" size="sm" onClick={refresh}>
              {t('retry')}
            </Button>
          </div>
          <VisitorsSection key={rangeKey} from={selection.from} to={selection.to} onOpenContact={setContactId} />
        </div>
      ) : !report ? (
        <SkeletonPage />
      ) : (
        <div className={cn('flex flex-col gap-4 transition-opacity', stale && 'pointer-events-none opacity-60')}>
          {report.failed.some((f) => f.section !== 'realtime') ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm text-foreground"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-warning" aria-hidden />
              <span>
                {t('partial', {
                  sections: report.failed
                    .filter((f) => f.section !== 'realtime')
                    .map((f) => t(`sections.${f.section}`))
                    .join(', '),
                })}
              </span>
            </div>
          ) : null}

          <KpiGrid report={report} />

          {/* Real-time truth: the site's own per-visitor log, right after the KPIs. */}
          <VisitorsSection key={rangeKey} from={selection.from} to={selection.to} onOpenContact={setContactId} />

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2">
              {gaFailed ? (
                <FailedCard title={t('visits.title')} />
              ) : (
                <VisitsChart series={report.ga?.series ?? []} granularity={report.granularity} />
              )}
            </div>
            <FunnelCard steps={report.funnel} />
          </div>

          <ActivityCard history={report.history} historyFailed={failed.has('history')} />

          <ClicksCard clicks={report.clicks} failed={failed.has('clicks')} />

          <div className="grid gap-4 lg:grid-cols-2">
            <PagesCard pages={report.ga?.pages ?? null} failed={gaFailed} />
            <SourcesCard channels={report.ga?.channels ?? null} devices={report.ga?.devices ?? null} failed={gaFailed} />
          </div>

          <GeoCard geo={report.ga?.geo ?? null} failed={gaFailed} />

          <BotCard
            crm={report.crm}
            events={report.ga?.events ?? null}
            crmFailed={failed.has('crm')}
            onOpenContact={setContactId}
          />

          <p className="flex items-center gap-1.5 pb-2 text-[11px] text-muted-foreground">
            <ChartNoAxesCombined className="size-3.5" aria-hidden />
            {t('footer')}
          </p>
        </div>
      )}

      <ContactDetailView
        open={contactId !== null}
        onOpenChange={(open) => {
          if (!open) setContactId(null)
        }}
        contactId={contactId}
        onUpdated={() => {}}
      />
    </div>
  )
}

function FailedCard({ title }: { title: string }) {
  const t = useTranslations('TrackingSolmit')
  return (
    <div className="flex h-full flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <p className="font-heading text-base font-medium">{title}</p>
      <EmptyState icon={AlertTriangle} title={t('sectionError')} hint={t('sectionErrorHint')} className="flex-1" />
    </div>
  )
}
