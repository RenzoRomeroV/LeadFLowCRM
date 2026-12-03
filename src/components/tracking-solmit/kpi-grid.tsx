'use client'

import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { DeltaBadge } from '@/components/dashboard/kpi-tile'
import { Skeleton } from '@/components/dashboard/skeleton'
import { Sparkline } from '@/components/dashboard/sparkline'
import { Card } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Change } from '@/lib/dashboard/overview'
import type { TrackingReport } from '@/lib/tracking-solmit/types'
import { formatSeconds } from './format'

const NO_CHANGE: Change = { percent: null, trend: 'flat', tone: 'neutral' }

function KpiCard({
  title,
  info,
  value,
  change,
  comparison,
  footer,
}: {
  title: string
  info: string
  value: ReactNode
  change: Change | null
  comparison: string
  footer?: ReactNode
}) {
  return (
    <Card size="sm" className="gap-2 px-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <span className="truncate">{title}</span>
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
      <p className="text-2xl leading-none font-semibold tracking-tight text-foreground tabular-nums">{value}</p>
      <div className="flex min-h-5 items-center justify-between gap-2">
        {change ? <DeltaBadge change={change} /> : <span />}
        <span className="truncate text-xs text-muted-foreground">{comparison}</span>
      </div>
      {footer ?? <div className="h-9" aria-hidden />}
    </Card>
  )
}

export function KpiGridSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 8 }, (_, i) => (
        <Card key={i} size="sm" className="gap-3 px-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-16" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-full" />
        </Card>
      ))}
    </div>
  )
}

export function KpiGrid({ report }: { report: TrackingReport }) {
  const t = useTranslations('TrackingSolmit.kpi')
  const format = useFormatter()
  const ga = report.ga
  const dash = t('none')
  const comparison = t('vsPrevious', { days: report.range.days })
  const num = (n: number) => format.number(n, { maximumFractionDigits: 0 })
  const series = ga?.series ?? []

  const conversion = report.summary.conversion
  const conversionValue =
    conversion?.current == null
      ? dash
      : format.number(conversion.current, { style: 'percent', maximumFractionDigits: 1 })

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        title={t('visitors')}
        info={t('visitorsInfo')}
        value={ga ? num(ga.kpis.visitors.current) : dash}
        change={ga?.kpis.visitors.change ?? null}
        comparison={comparison}
        footer={ga ? <Sparkline values={series.map((p) => p.visitors)} /> : undefined}
      />
      <KpiCard
        title={t('sessions')}
        info={t('sessionsInfo')}
        value={ga ? num(ga.kpis.sessions.current) : dash}
        change={ga?.kpis.sessions.change ?? null}
        comparison={comparison}
        footer={ga ? <Sparkline values={series.map((p) => p.sessions)} /> : undefined}
      />
      <KpiCard
        title={t('pageViews')}
        info={t('pageViewsInfo')}
        value={ga ? num(ga.kpis.pageViews.current) : dash}
        change={ga?.kpis.pageViews.change ?? null}
        comparison={comparison}
        footer={ga ? <Sparkline values={series.map((p) => p.pageViews)} /> : undefined}
      />
      <KpiCard
        title={t('avgTime')}
        info={t('avgTimeInfo')}
        value={ga ? formatSeconds(ga.kpis.avgSessionDuration.current) : dash}
        change={ga?.kpis.avgSessionDuration.change ?? null}
        comparison={comparison}
        footer={
          ga ? (
            <p className="text-xs text-muted-foreground">
              {t('engagementRate', {
                rate: format.number(ga.kpis.engagementRate.current, { style: 'percent', maximumFractionDigits: 0 }),
              })}
            </p>
          ) : undefined
        }
      />
      <KpiCard
        title={t('clicks')}
        info={t('clicksInfo')}
        value={ga ? num(ga.events.clicks.current) : dash}
        change={ga?.events.clicks.change ?? null}
        comparison={comparison}
        footer={
          ga ? <p className="text-xs text-muted-foreground">{t('clickUsers', { count: ga.events.clickUsers })}</p> : undefined
        }
      />
      <KpiCard
        title={t('chats')}
        info={t('chatsInfo')}
        value={ga ? num(ga.events.chats.current) : dash}
        change={ga?.events.chats.change ?? null}
        comparison={comparison}
        footer={
          ga ? <p className="text-xs text-muted-foreground">{t('chatUsers', { count: ga.events.chatUsers })}</p> : undefined
        }
      />
      <KpiCard
        title={t('botLeads')}
        info={t('botLeadsInfo')}
        value={report.summary.botLeads ? num(report.summary.botLeads.current) : dash}
        change={report.summary.botLeads?.change ?? null}
        comparison={comparison}
        footer={
          report.crm ? (
            <p className="text-xs text-muted-foreground">{t('withDeal', { count: report.crm.withDeal })}</p>
          ) : undefined
        }
      />
      <KpiCard
        title={t('conversion')}
        info={t('conversionInfo')}
        value={conversionValue}
        change={conversion ? (conversion.current == null ? NO_CHANGE : conversion.change) : null}
        comparison={comparison}
        footer={<p className="text-xs text-muted-foreground">{t('conversionFooter')}</p>}
      />
    </div>
  )
}
