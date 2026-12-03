'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { ExternalLink, MousePointerClick } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { ClickRow, ClicksSection } from '@/lib/tracking-solmit/types'
import { LINK_TYPES, colorForKey, linkDestination, pct } from './format'
import { SectionError } from './section-error'

/** Rows shown before the links table scrolls (it otherwise grew far past the chart beside it). */
const VISIBLE_ROWS = 5

export function TypePill({ type }: { type: string | null }) {
  const t = useTranslations('TrackingSolmit.clicks.types')
  const known = type && (LINK_TYPES as readonly string[]).includes(type)
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-foreground">
      <span className="size-1.5 rounded-full" style={{ background: colorForKey(type, LINK_TYPES) }} aria-hidden />
      {known ? t(type) : (type ?? t('unknown'))}
    </span>
  )
}

function ClickTable({ links }: { links: ClickRow[] }) {
  const t = useTranslations('TrackingSolmit.clicks')
  const format = useFormatter()
  const boxRef = useRef<HTMLDivElement>(null)
  const [maxHeight, setMaxHeight] = useState<number>()
  const [atEnd, setAtEnd] = useState(links.length <= VISIBLE_ROWS)

  // Cap the box at the bottom of the 5th row (rows vary in height), and keep
  // it right when the card is resized.
  useLayoutEffect(() => {
    const box = boxRef.current
    const table = box?.querySelector('table')
    if (!box || !table) return
    const measure = () => {
      const rows = table.querySelectorAll('tbody tr')
      const last = rows[VISIBLE_ROWS - 1]
      if (!last || rows.length <= VISIBLE_ROWS) {
        setMaxHeight(undefined)
        setAtEnd(true)
        return
      }
      setMaxHeight(Math.ceil(last.getBoundingClientRect().bottom - table.getBoundingClientRect().top))
      setAtEnd(box.scrollTop + box.clientHeight >= box.scrollHeight - 2)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(table)
    return () => observer.disconnect()
  }, [links])

  return (
    <div className="relative">
      <div
        ref={boxRef}
        className="relative -mx-4 max-h-[22rem] overflow-auto scrollbar-none px-4"
        style={maxHeight ? { maxHeight } : undefined}
        onScroll={(e) => {
          const el = e.currentTarget
          setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 2)
        }}
      >
      <table className="w-full min-w-[520px] text-sm">
        <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)]">
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">{t('colLink')}</th>
            <th className="py-2 pr-3 font-medium">{t('colDestination')}</th>
            <th className="py-2 pr-3 font-medium">{t('colType')}</th>
            <th className="py-2 text-right font-medium">{t('colClicks')}</th>
          </tr>
        </thead>
        <tbody>
          {links.map((l, i) => {
            const dest = linkDestination(l.url)
            return (
              <tr key={`${l.section}|${l.text}|${l.url}|${i}`} className="border-b border-border/60 last:border-0">
                <td className="max-w-[220px] py-2 pr-3 align-top">
                  <p className="truncate font-medium text-foreground" title={l.text ?? undefined}>
                    {l.text ?? t('noText')}
                  </p>
                  <p className="truncate text-xs text-muted-foreground" title={l.section ?? undefined}>
                    {l.section ?? t('noSection')}
                  </p>
                </td>
                <td className="max-w-[200px] py-2 pr-3 align-top">
                  {dest.href ? (
                    <a
                      href={dest.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                      title={l.url ?? undefined}
                    >
                      <span className="truncate">{dest.label}</span>
                      <ExternalLink className="size-3 shrink-0" aria-hidden />
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground">{dest.label}</span>
                  )}
                </td>
                <td className="py-2 pr-3 align-top">
                  <TypePill type={l.type} />
                </td>
                <td className="py-2 text-right align-top font-semibold tabular-nums text-foreground">
                  {format.number(l.clicks)}
                  <p className="text-[11px] font-normal text-muted-foreground">{t('users', { count: l.users })}</p>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
      {/* The scrollbar is hidden, so a fade tells there are more rows below. */}
      {!atEnd && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-card to-transparent"
          aria-hidden
        />
      )}
    </div>
  )
}

export function ClicksCard({ clicks, failed }: { clicks: ClicksSection | null; failed: boolean }) {
  const t = useTranslations('TrackingSolmit.clicks')
  const format = useFormatter()

  const sections = (clicks?.bySection ?? []).slice(0, 8).map((s) => ({
    name: s.section ?? t('noSection'),
    clicks: s.clicks,
  }))
  const byType = new Map<string, number>()
  for (const l of clicks?.links ?? []) byType.set(l.type ?? '', (byType.get(l.type ?? '') ?? 0) + l.clicks)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {failed ? (
          <SectionError />
        ) : !clicks || clicks.total === 0 ? (
          <EmptyState icon={MousePointerClick} title={t('empty')} hint={t('emptyHint')} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,4fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              <div>
                <p className="text-xs font-medium text-muted-foreground">{t('bySection')}</p>
                <div className="mt-2 w-full" style={{ height: Math.max(120, sections.length * 36) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={sections} layout="vertical" margin={{ top: 0, right: 32, bottom: 0, left: 0 }} barCategoryGap={8}>
                      <XAxis type="number" hide allowDecimals={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={130}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                        tickFormatter={(v: string) => (v.length > 20 ? `${v.slice(0, 19)}…` : v)}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null
                          const p = payload[0].payload as { name: string; clicks: number }
                          const share = pct(p.clicks, clicks.total)
                          return (
                            <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
                              <p className="font-medium">{p.name}</p>
                              <p className="tabular-nums">
                                {t('clicksCount', { count: p.clicks })}
                                {share != null ? ` · ${format.number(share / 100, { style: 'percent', maximumFractionDigits: 0 })}` : ''}
                              </p>
                            </div>
                          )
                        }}
                      />
                      <Bar
                        dataKey="clicks"
                        fill="var(--primary)"
                        radius={[0, 4, 4, 0]}
                        maxBarSize={22}
                        isAnimationActive={false}
                        label={{ position: 'right', fontSize: 11, fill: 'var(--foreground)' }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">{t('byType')}</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {[...byType.entries()]
                    .sort((a, b) => b[1] - a[1])
                    .map(([type, count]) => (
                      <li key={type} className="inline-flex items-center gap-1.5">
                        <TypePill type={type || null} />
                        <span className="text-xs font-semibold tabular-nums text-foreground">{format.number(count)}</span>
                      </li>
                    ))}
                </ul>
              </div>
            </div>
            <div className="min-w-0">
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                {t('topLinks')} <span className="tabular-nums">({format.number(Math.min(clicks.links.length, 50))})</span>
              </p>
              <ClickTable links={clicks.links.slice(0, 50)} />
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
