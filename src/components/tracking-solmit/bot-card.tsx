'use client'

import Link from 'next/link'
import { Bot, CalendarCheck, ChevronRight, Trophy, XCircle } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { EmptyState } from '@/components/dashboard/empty-state'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TRACKING_TZ } from '@/lib/tracking-solmit/range'
import type { BotLead, CrmSection, GaEvents } from '@/lib/tracking-solmit/types'
import { cn } from '@/lib/utils'
import { pct } from './format'
import { SectionError } from './section-error'

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">{value}</p>
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function DealPill({ lead }: { lead: BotLead }) {
  const t = useTranslations('TrackingSolmit.bot')
  if (!lead.deal) {
    return <span className="text-[11px] text-muted-foreground">{t('noDeal')}</span>
  }
  const { status, stageName, stageColor, pipelineName } = lead.deal
  if (status === 'won' || status === 'lost') {
    const Icon = status === 'won' ? Trophy : XCircle
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
          status === 'won' ? 'bg-status-good/12 text-status-good' : 'bg-status-critical/12 text-status-critical',
        )}
      >
        <Icon className="size-3" aria-hidden />
        {t(status)}
      </span>
    )
  }
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-foreground"
      title={pipelineName ?? undefined}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: stageColor ?? 'var(--muted-foreground)' }} aria-hidden />
      <span className="truncate">{stageName ?? t('open')}</span>
    </span>
  )
}

export function BotCard({
  crm,
  events,
  crmFailed,
  onOpenContact,
}: {
  crm: CrmSection | null
  events: GaEvents | null
  crmFailed: boolean
  onOpenContact: (contactId: string) => void
}) {
  const t = useTranslations('TrackingSolmit.bot')
  const format = useFormatter()
  const leads = crm?.leads ?? []
  const meetings = leads.filter((l) => l.wantsMeeting).length
  const leaveRate = crm && events ? pct(crm.count, events.chatUsers) : null
  const percent = (v: number | null) =>
    v == null ? '—' : format.number(Math.min(v, 100) / 100, { style: 'percent', maximumFractionDigits: 0 })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
        <CardAction>
          <Link href="/leads-web" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            {t('openLeadsWeb')}
            <ChevronRight className="size-3" aria-hidden />
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label={t('chats')}
            value={events ? format.number(events.chats.current) : '—'}
            hint={events ? t('chatUsers', { count: events.chatUsers }) : undefined}
          />
          <Stat label={t('leads')} value={crm ? format.number(crm.count) : '—'} />
          <Stat label={t('leaveRate')} value={percent(leaveRate)} hint={t('leaveRateHint')} />
          <Stat label={t('meetings')} value={crm ? format.number(meetings) : '—'} />
        </div>

        {crmFailed ? (
          <SectionError />
        ) : leads.length === 0 ? (
          <EmptyState icon={Bot} title={t('empty')} hint={t('emptyHint')} />
        ) : (
          <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">
            {leads.slice(0, 25).map((lead) => {
              const content = (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="truncate font-medium text-foreground">{lead.name}</span>
                      {lead.wantsMeeting ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                          <CalendarCheck className="size-3" aria-hidden />
                          {t('wantsMeeting')}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {lead.aiProblem ?? t('noProblem')}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {format.dateTime(new Date(lead.createdAt), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TRACKING_TZ })}
                    </span>
                    <DealPill lead={lead} />
                  </div>
                </>
              )
              return (
                <li key={lead.id}>
                  {lead.contactId ? (
                    <button
                      type="button"
                      onClick={() => onOpenContact(lead.contactId as string)}
                      className="flex w-full items-start gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                      aria-label={t('openContact', { name: lead.name })}
                    >
                      {content}
                    </button>
                  ) : (
                    <div className="flex w-full items-start gap-3 px-3 py-2.5 text-sm">{content}</div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
