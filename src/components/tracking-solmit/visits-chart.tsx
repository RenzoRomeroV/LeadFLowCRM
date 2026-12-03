'use client'

import { LineChart as LineIcon } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { Granularity, SeriesPoint } from '@/lib/tracking-solmit/types'

import { seriesKeyLabel } from './format'

const VISITORS_COLOR = 'var(--primary)'
const SESSIONS_COLOR = 'var(--ts-cat-other)'

export function VisitsChart({ series, granularity }: { series: SeriesPoint[]; granularity: Granularity }) {
  const t = useTranslations('TrackingSolmit.visits')
  const locale = useLocale()
  const hasData = series.some((p) => p.visitors > 0 || p.sessions > 0)

  // Keys are Lima wall-clock; never format them through the viewer's zone.
  const label = (key: string) => seriesKeyLabel(key, granularity, locale)
  const longLabel = (key: string) => seriesKeyLabel(key, granularity, locale, true)

  const totals = series.reduce(
    (acc, p) => ({ visitors: acc.visitors + p.visitors, best: p.visitors > acc.best.visitors ? p : acc.best }),
    { visitors: 0, best: series[0] ?? { key: '', visitors: 0, sessions: 0, pageViews: 0 } },
  )

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{granularity === 'hour' ? t('titleHour') : t('title')}</CardTitle>
        <CardDescription>
          {hasData && totals.best.visitors > 0
            ? t('bestDay', { label: longLabel(totals.best.key), count: totals.best.visitors })
            : t('description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {!hasData ? (
          <EmptyState icon={LineIcon} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
        ) : (
          <>
            <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground" aria-label={t('legend')}>
              <li className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded-full" style={{ background: VISITORS_COLOR }} aria-hidden />
                {t('visitors')}
              </li>
              <li className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded-full" style={{ background: SESSIONS_COLOR }} aria-hidden />
                {t('sessions')}
              </li>
            </ul>
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <defs>
                    <linearGradient id="ts-visitors-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={VISITORS_COLOR} stopOpacity={0.25} />
                      <stop offset="100%" stopColor={VISITORS_COLOR} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="key"
                    tickFormatter={label}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    width={40}
                    tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                  />
                  <Tooltip
                    cursor={{ stroke: 'var(--muted-foreground)', strokeWidth: 1, strokeDasharray: '3 3' }}
                    content={({ active, payload, label: key }) => {
                      if (!active || !payload?.length) return null
                      const p = payload[0].payload as SeriesPoint
                      return (
                        <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
                          <p className="mb-1 font-medium">{longLabel(String(key))}</p>
                          <p className="flex items-center gap-2">
                            <span className="size-2 rounded-full" style={{ background: VISITORS_COLOR }} />
                            {t('visitors')}: <span className="font-semibold tabular-nums">{p.visitors}</span>
                          </p>
                          <p className="flex items-center gap-2">
                            <span className="size-2 rounded-full" style={{ background: SESSIONS_COLOR }} />
                            {t('sessions')}: <span className="font-semibold tabular-nums">{p.sessions}</span>
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            {t('pageViews')}: <span className="tabular-nums">{p.pageViews}</span>
                          </p>
                        </div>
                      )
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="sessions"
                    stroke={SESSIONS_COLOR}
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    fill="none"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="visitors"
                    stroke={VISITORS_COLOR}
                    strokeWidth={2}
                    fill="url(#ts-visitors-fill)"
                    dot={series.length <= 2 ? { r: 4, fill: VISITORS_COLOR } : false}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--card)' }}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
