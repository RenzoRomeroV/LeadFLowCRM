'use client'

import { useState } from 'react'
import { CalendarRange, Info, RefreshCw } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  MAX_RANGE_DAYS,
  RANGE_PRESETS,
  TRACKING_TZ,
  daysInclusive,
  limaToday,
  type RangePreset,
} from '@/lib/tracking-solmit/range'
import type { DateRangeYmd } from '@/lib/tracking-solmit/types'
import { cn } from '@/lib/utils'

export type Selection = DateRangeYmd & { preset: RangePreset | 'custom' }

function parseYmd(ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function TrackingHeader({
  selection,
  onPreset,
  onCustom,
  liveUsers,
  generatedAt,
  refreshing,
  onRefresh,
}: {
  selection: Selection
  onPreset: (preset: RangePreset) => void
  onCustom: (range: DateRangeYmd) => void
  liveUsers: number | null
  generatedAt: string | null
  refreshing: boolean
  onRefresh: () => void
}) {
  const t = useTranslations('TrackingSolmit.header')
  const format = useFormatter()

  const rangeLabel =
    selection.from === selection.to
      ? format.dateTime(parseYmd(selection.from), { day: 'numeric', month: 'short', year: 'numeric' })
      : `${format.dateTime(parseYmd(selection.from), { day: 'numeric', month: 'short' })} – ${format.dateTime(
          parseYmd(selection.to),
          { day: 'numeric', month: 'short', year: 'numeric' },
        )}`

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
            <LiveBadge users={liveUsers} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Tabs
            value={selection.preset}
            onValueChange={(v) => {
              if (v !== 'custom') onPreset(v as RangePreset)
            }}
          >
            <TabsList>
              {RANGE_PRESETS.map((p) => (
                <TabsTrigger key={p} value={p} className="px-2.5 text-xs">
                  {t(`presets.${p}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <CustomRange selection={selection} onApply={onCustom} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <CalendarRange className="size-3.5 text-muted-foreground" aria-hidden />
          {rangeLabel}
        </span>
        <span className="inline-flex items-center gap-1">
          <Info className="size-3.5" aria-hidden />
          {t('gaDelay')}
        </span>
        {generatedAt ? (
          <span>{t('updatedAt', { time: format.dateTime(new Date(generatedAt), { hour: 'numeric', minute: '2-digit', timeZone: TRACKING_TZ }) })}</span>
        ) : null}
        <Button
          variant="ghost"
          size="xs"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label={t('refresh')}
          className="text-muted-foreground"
        >
          <RefreshCw className={cn('size-3', refreshing && 'animate-spin')} aria-hidden />
          {t('refresh')}
        </Button>
      </div>
    </div>
  )
}

function LiveBadge({ users }: { users: number | null }) {
  const t = useTranslations('TrackingSolmit.header')
  if (users == null) return null
  const active = users > 0
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums',
        active
          ? 'border-status-good/30 bg-status-good/10 text-status-good'
          : 'border-border bg-muted text-muted-foreground',
      )}
      title={t('liveHint')}
    >
      <span className="relative flex size-2">
        {active ? (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-status-good opacity-60" />
        ) : null}
        <span className={cn('relative inline-flex size-2 rounded-full', active ? 'bg-status-good' : 'bg-muted-foreground/60')} />
      </span>
      {t('liveNow', { count: users })}
    </span>
  )
}

function CustomRange({ selection, onApply }: { selection: Selection; onApply: (r: DateRangeYmd) => void }) {
  const t = useTranslations('TrackingSolmit.header')
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(selection.from)
  const [to, setTo] = useState(selection.to)
  const today = limaToday()

  const days = from && to ? daysInclusive(from, to) : 0
  const error =
    !from || !to
      ? null
      : from > to
        ? t('errorOrder')
        : to > today
          ? t('errorFuture')
          : days > MAX_RANGE_DAYS
            ? t('errorTooLong')
            : null

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setFrom(selection.from)
          setTo(selection.to)
        }
        setOpen(next)
      }}
    >
      <PopoverTrigger
        render={
          <Button variant={selection.preset === 'custom' ? 'secondary' : 'outline'} size="sm" className="h-8">
            <CalendarRange aria-hidden />
            {t('presets.custom')}
          </Button>
        }
      />
      <PopoverContent align="end" className="w-64">
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="ts-from">{t('from')}</Label>
            <Input id="ts-from" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ts-to">{t('to')}</Label>
            <Input id="ts-to" type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          <Button
            size="sm"
            disabled={!from || !to || !!error}
            onClick={() => {
              onApply({ from, to })
              setOpen(false)
            }}
          >
            {t('apply')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
