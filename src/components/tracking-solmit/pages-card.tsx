'use client'

import { FileText } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { PageRow } from '@/lib/tracking-solmit/types'
import { formatSeconds, pct } from './format'
import { SectionError } from './section-error'

/** "SOLMIT | Fábrica de software…" → "Fábrica de software…" when the brand prefix is the same everywhere. */
function cleanTitle(title: string): string {
  const parts = title.split(/\s+[|·–-]\s+/)
  return parts.length > 1 && /^solmit$/i.test(parts[0].trim()) ? parts.slice(1).join(' · ') : title
}

export function PagesCard({ pages, failed }: { pages: PageRow[] | null; failed: boolean }) {
  const t = useTranslations('TrackingSolmit.pages')
  const format = useFormatter()
  const top = Math.max(0, ...(pages ?? []).map((p) => p.views))

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        {failed ? (
          <SectionError />
        ) : !pages || pages.length === 0 ? (
          <EmptyState icon={FileText} title={t('empty')} />
        ) : (
          <ul className="flex flex-col gap-3">
            <li className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t('colPage')}</span>
              <span className="flex gap-4">
                <span className="w-12 text-right">{t('colViews')}</span>
                <span className="hidden w-16 text-right sm:inline">{t('colTime')}</span>
              </span>
            </li>
            {pages.slice(0, 10).map((p) => (
              <li key={p.path} className="min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground" title={p.title}>
                      {p.path === '/' ? t('home') : cleanTitle(p.title)}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{p.path}</p>
                  </div>
                  <div className="flex shrink-0 gap-4 text-sm tabular-nums">
                    <span className="w-12 text-right font-semibold text-foreground">{format.number(p.views)}</span>
                    <span className="hidden w-16 text-right text-muted-foreground sm:inline">
                      {formatSeconds(p.avgEngagementSeconds)}
                    </span>
                  </div>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-primary/70" style={{ width: `${pct(p.views, top) ?? 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
