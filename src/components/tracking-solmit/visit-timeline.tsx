'use client'

import { useEffect, useState } from 'react'
import { Bot, Eye, LogOut, MousePointerClick, Timer, UserCheck } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'

import type { SessionTimeline, TimelineEvent } from '@/lib/site-tracking/types'
import { cn } from '@/lib/utils'
import { formatSeconds } from './format'
import { limaTime, pageLabel, urlLabel } from './visitors-format'

const LINK_TYPE_KEYS = ['subpagina', 'interno', 'externo', 'whatsapp', 'email', 'telefono', 'boton'] as const

type State = { key: string; kind: 'ok'; data: SessionTimeline } | { key: string; kind: 'error' }

const ICONS = {
  page_view: Eye,
  click: MousePointerClick,
  chat_open: Bot,
  lead: UserCheck,
  leave: LogOut,
  heartbeat: Timer,
} as const

function EventLine({ e }: { e: TimelineEvent }) {
  const t = useTranslations('TrackingSolmit.visitors.timeline')
  const home = useTranslations('TrackingSolmit.pages')('home')
  const locale = useLocale()
  const page = pageLabel(e.path, home)

  let text: string
  let detail: string | null = null
  switch (e.type) {
    case 'page_view':
      text = t('pageView', { page: e.title ?? page })
      detail = e.title ? page : null
      break
    case 'click': {
      text = e.linkText ? t('click', { text: e.linkText }) : t('clickNoText')
      const type =
        e.linkType && (LINK_TYPE_KEYS as readonly string[]).includes(e.linkType)
          ? t(`linkTypes.${e.linkType as (typeof LINK_TYPE_KEYS)[number]}`)
          : null
      const dest = urlLabel(e.linkUrl)
      detail =
        [e.linkSection ? t('inSection', { section: e.linkSection }) : null, dest ? `→ ${dest}` : null, type]
          .filter(Boolean)
          .join(' · ') || null
      break
    }
    case 'chat_open':
      text = t('chatOpen')
      detail = page
      break
    case 'lead':
      text = t('lead')
      detail = page
      break
    case 'leave':
      text = t('leave', { page })
      break
    default:
      text = t('heartbeat')
  }

  const Icon = ICONS[e.type] ?? Eye
  const strong = e.type === 'lead' || e.type === 'chat_open'
  return (
    <li className="flex items-start gap-2.5 py-1.5 text-sm">
      <span className="w-[4.25rem] shrink-0 pt-px font-medium tabular-nums text-foreground">{limaTime(e.ts, locale)}</span>
      <span
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full',
          strong ? 'bg-status-good/15 text-status-good' : e.type === 'click' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
        )}
        aria-hidden
      >
        <Icon className="size-3" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('break-words', strong ? 'font-medium text-foreground' : 'text-foreground')}>{text}</span>
        {detail ? <span className="block text-xs break-words text-muted-foreground">{detail}</span> : null}
      </span>
    </li>
  )
}

/**
 * Second-by-second journey of one recorded visit. Loads on mount and again
 * whenever `refreshKey` changes (the visit's last activity), so an open
 * timeline of a live visit keeps up with the 30 s poll.
 */
export function VisitTimeline({ sessionId, refreshKey }: { sessionId: string; refreshKey: string }) {
  const t = useTranslations('TrackingSolmit.visitors.timeline')
  const home = useTranslations('TrackingSolmit.pages')('home')
  const [state, setState] = useState<State | null>(null)
  const key = `${sessionId}|${refreshKey}`

  useEffect(() => {
    let alive = true
    fetch(`/api/tracking-solmit/visitors/${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive) return
        if (!res.ok) return setState((prev) => (prev?.kind === 'ok' ? prev : { key, kind: 'error' }))
        const data = (await res.json()) as SessionTimeline
        if (alive) setState({ key, kind: 'ok', data })
      })
      .catch(() => {
        if (alive) setState((prev) => (prev?.kind === 'ok' ? prev : { key, kind: 'error' }))
      })
    return () => {
      alive = false
    }
  }, [sessionId, key])

  if (!state) {
    return (
      <p className="text-xs text-muted-foreground" aria-busy>
        {t('loading')}
      </p>
    )
  }
  if (state.kind === 'error') return <p className="text-xs text-status-critical">{t('error')}</p>

  const { session, events, truncated } = state.data
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">
        {t('summary', { page: pageLabel(session.landingPath, home), active: formatSeconds(session.activeS) })}
      </p>
      {events.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('empty')}</p>
      ) : (
        <ol className="flex flex-col divide-y divide-border/40">
          {events.map((e) => (
            <EventLine key={e.id} e={e} />
          ))}
        </ol>
      )}
      {truncated ? <p className="text-[11px] text-muted-foreground">{t('truncated', { count: events.length })}</p> : null}
    </div>
  )
}
