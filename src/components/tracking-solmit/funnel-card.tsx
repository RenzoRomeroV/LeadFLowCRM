'use client'

import { ChevronDown } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { FunnelStep } from '@/lib/tracking-solmit/types'
import { pct } from './format'

export function FunnelCard({ steps }: { steps: FunnelStep[] }) {
  const t = useTranslations('TrackingSolmit.funnel')
  const format = useFormatter()
  const top = Math.max(0, ...steps.map((s) => s.value ?? 0))

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col">
          {steps.map((step, i) => {
            const prev = i > 0 ? steps[i - 1].value : null
            const width = step.value != null ? (pct(step.value, top) ?? 0) : 0
            const fromPrev = step.value != null && prev != null ? pct(step.value, prev) : null
            return (
              <li key={step.key}>
                {i > 0 ? (
                  <div className="flex items-center gap-1.5 py-1 pl-1 text-[11px] text-muted-foreground">
                    <ChevronDown className="size-3" aria-hidden />
                    {fromPrev != null
                      ? t('ofPrevious', { percent: format.number(fromPrev / 100, { style: 'percent', maximumFractionDigits: 0 }) })
                      : t('noRate')}
                  </div>
                ) : null}
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate text-foreground">{t(`steps.${step.key}`)}</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {step.value == null ? t('none') : format.number(step.value)}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-500"
                    style={{ width: `${step.value ? Math.max(width, 2) : 0}%`, opacity: 1 - i * 0.1 }}
                  />
                </div>
              </li>
            )
          })}
        </ol>
        <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">{t('footnote')}</p>
      </CardContent>
    </Card>
  )
}
