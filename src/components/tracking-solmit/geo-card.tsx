'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { MapPinned } from 'lucide-react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Skeleton } from '@/components/dashboard/skeleton'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { GeoSummary } from '@/lib/tracking-solmit/types'
import type { MapFocus } from './geo-map'
import { SectionError } from './section-error'

// Leaflet touches `window` on import — client only.
const GeoMap = dynamic(() => import('./geo-map'), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full rounded-lg" />,
})

type ListView = 'countries' | 'cities'

function flag(countryId: string | null): string {
  if (!countryId || !/^[A-Z]{2}$/.test(countryId)) return '🌐'
  return String.fromCodePoint(...[...countryId].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
}

export function GeoCard({ geo, failed }: { geo: GeoSummary | null; failed: boolean }) {
  const t = useTranslations('TrackingSolmit.geo')
  const format = useFormatter()
  const [focus, setFocus] = useState<MapFocus>('world')
  const [view, setView] = useState<ListView>('countries')
  const locale = useLocale()
  const regionNames = useMemo(() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      return null
    }
  }, [locale])
  const countryName = (id: string | null, fallback: string | null) => {
    if (id && regionNames) {
      try {
        return regionNames.of(id) ?? fallback ?? id
      } catch {
        /* unknown code */
      }
    }
    return fallback ?? t('unknownPlace')
  }

  const points = useMemo(
    () =>
      (geo?.points ?? []).map((p) => {
        if (p.kind !== 'country' || !regionNames) return p
        try {
          return { ...p, label: regionNames.of(p.code) ?? p.label }
        } catch {
          return p
        }
      }),
    [geo, regionNames],
  )

  const total = (geo?.countries ?? []).reduce((s, c) => s + c.users, 0)
  const hasData = total > 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
        {hasData && !failed ? (
          <CardAction>
            <Tabs value={focus} onValueChange={(v) => setFocus(v as MapFocus)}>
              <TabsList>
                <TabsTrigger value="world" className="px-2.5 text-xs">
                  {t('world')}
                </TabsTrigger>
                <TabsTrigger value="peru" className="px-2.5 text-xs">
                  {t('peru')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        {failed ? (
          <SectionError />
        ) : !geo || !hasData ? (
          <EmptyState icon={MapPinned} title={t('empty')} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="relative z-0 h-[280px] overflow-hidden rounded-lg ring-1 ring-border sm:h-[380px]">
              <GeoMap points={points} focus={focus} />
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <Tabs value={view} onValueChange={(v) => setView(v as ListView)}>
                <TabsList>
                  <TabsTrigger value="countries" className="px-2.5 text-xs">
                    {t('countries')}
                  </TabsTrigger>
                  <TabsTrigger value="cities" className="px-2.5 text-xs">
                    {t('cities')}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <ul className="relative flex max-h-[320px] flex-col divide-y divide-border/60 overflow-y-auto scrollbar-none pr-1">
                {view === 'countries'
                  ? geo.countries.map((c) => (
                      <li key={c.countryId ?? c.country ?? 'unknown'} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span aria-hidden>{flag(c.countryId)}</span>
                          <span className="truncate text-foreground">{countryName(c.countryId, c.country)}</span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">{format.number(c.users)}</span>
                      </li>
                    ))
                  : geo.cities.map((c, i) => (
                      <li key={`${c.countryId}|${c.region}|${c.city}|${i}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0">
                          <span className="block truncate text-foreground">
                            <span aria-hidden className="mr-2">
                              {flag(c.countryId)}
                            </span>
                            {c.city ?? t('unknownCity')}
                          </span>
                          <span className="block truncate pl-7 text-xs text-muted-foreground">
                            {[c.region, countryName(c.countryId, c.country)].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">{format.number(c.users)}</span>
                      </li>
                    ))}
              </ul>
              {geo.unmappedUsers > 0 ? (
                <p className="text-xs text-muted-foreground">{t('unmapped', { count: geo.unmappedUsers })}</p>
              ) : null}
              <p className="text-[11px] text-muted-foreground">{t('precision')}</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
