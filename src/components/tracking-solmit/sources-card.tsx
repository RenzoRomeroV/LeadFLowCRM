'use client'

import { Monitor, Smartphone, Tablet, Share2, HelpCircle } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { ShareRow } from '@/lib/tracking-solmit/types'
import { CHANNEL_ORDER, DEVICE_ORDER, colorForKey, pct } from './format'
import { SectionError } from './section-error'

const DEVICE_ICONS = { desktop: Monitor, mobile: Smartphone, tablet: Tablet } as const

export function SourcesCard({
  channels,
  devices,
  failed,
}: {
  channels: ShareRow[] | null
  devices: ShareRow[] | null
  failed: boolean
}) {
  const t = useTranslations('TrackingSolmit.sources')
  const format = useFormatter()

  const channelLabel = (name: string | null) =>
    name && (CHANNEL_ORDER as readonly string[]).includes(name)
      ? t(`channels.${name.replace(/^\w/, (c) => c.toLowerCase()).replace(/\s+(\w)/g, (_, c: string) => c.toUpperCase())}`)
      : (name ?? t('unknown'))
  const deviceLabel = (name: string | null) =>
    name && (DEVICE_ORDER as readonly string[]).includes(name) ? t(`devices.${name}`) : (name ?? t('unknown'))

  const totalChannels = (channels ?? []).reduce((s, c) => s + c.users, 0)
  const totalDevices = (devices ?? []).reduce((s, c) => s + c.users, 0)
  const donut = (channels ?? []).map((c) => ({
    name: channelLabel(c.name),
    users: c.users,
    color: colorForKey(c.name, CHANNEL_ORDER),
  }))
  const share = (part: number, whole: number) => {
    const p = pct(part, whole)
    return p == null ? '—' : format.number(p / 100, { style: 'percent', maximumFractionDigits: 0 })
  }

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-6">
        {failed ? (
          <SectionError />
        ) : totalChannels === 0 && totalDevices === 0 ? (
          <EmptyState icon={Share2} title={t('empty')} />
        ) : (
          <>
            <div className="grid items-center gap-4 sm:grid-cols-[160px_1fr]">
              <div className="relative mx-auto size-40">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donut}
                      dataKey="users"
                      nameKey="name"
                      innerRadius="62%"
                      outerRadius="100%"
                      paddingAngle={donut.length > 1 ? 2 : 0}
                      stroke="var(--card)"
                      strokeWidth={2}
                      isAnimationActive={false}
                    >
                      {donut.map((d) => (
                        <Cell key={d.name} fill={d.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null
                        const p = payload[0].payload as (typeof donut)[number]
                        return (
                          <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
                            <p className="font-medium">{p.name}</p>
                            <p className="tabular-nums">
                              {t('visitors', { count: p.users })} · {share(p.users, totalChannels)}
                            </p>
                          </div>
                        )
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-semibold tabular-nums text-foreground">{format.number(totalChannels)}</span>
                  <span className="text-[11px] text-muted-foreground">{t('visitorsShort')}</span>
                </div>
              </div>
              <ul className="flex flex-col gap-2" aria-label={t('channelsTitle')}>
                {donut.map((d) => (
                  <li key={d.name} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-sm" style={{ background: d.color }} aria-hidden />
                      <span className="truncate text-foreground">{d.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      <span className="font-semibold text-foreground">{format.number(d.users)}</span> ·{' '}
                      {share(d.users, totalChannels)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">{t('devicesTitle')}</p>
              <ul className="flex flex-col gap-2.5">
                {(devices ?? []).map((d) => {
                  const Icon = (d.name && DEVICE_ICONS[d.name as keyof typeof DEVICE_ICONS]) || HelpCircle
                  const p = pct(d.users, totalDevices) ?? 0
                  return (
                    <li key={d.name ?? 'unknown'} className="grid grid-cols-[20px_1fr_auto] items-center gap-2 text-sm">
                      <Icon className="size-4 text-muted-foreground" aria-hidden />
                      <div className="min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-foreground">{deviceLabel(d.name)}</span>
                          <span className="text-xs tabular-nums text-muted-foreground">{share(d.users, totalDevices)}</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${p}%`, background: colorForKey(d.name, DEVICE_ORDER) }}
                          />
                        </div>
                      </div>
                      <span className="w-8 text-right font-semibold tabular-nums text-foreground">
                        {format.number(d.users)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
