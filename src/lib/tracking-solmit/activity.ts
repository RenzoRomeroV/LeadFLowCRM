import type { Ga4ReportResponse } from '@/lib/ga4/client'

import { TRACKING_TZ } from './range'
import { HISTORY_LIMIT } from './requests'
import { flattenRows } from './shape'
import type { HistoryDay, HistoryEvent, HistorySection, LiveRow } from './types'

const MINUTE_MS = 60_000

/** Events GA adds on its own that only repeat what the visitor already did. */
const NOISE_EVENTS = new Set(['user_engagement', 'click'])

const KNOWN_EVENTS = new Set([
  'page_view',
  'click_link',
  'start_chat',
  'generate_lead',
  'first_visit',
  'session_start',
  'scroll',
  'user_engagement',
  'click',
])

/** i18n key suffix (`TrackingSolmit.activity.events.<key>`) for a GA event name. */
export function eventLabelKey(event: string): string {
  return KNOWN_EVENTS.has(event) ? event : 'other'
}

const limaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: TRACKING_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** `HH:MM` on the Lima clock for the minute that was `minutesAgo` before `now`. */
export function minutesAgoToLimaTime(now: Date, minutesAgo: number): string {
  const ms = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS - minutesAgo * MINUTE_MS
  const parts = limaClock.formatToParts(new Date(ms))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return `${get('hour')}:${get('minute')}`
}

function orNull(value: string | undefined): string | null {
  if (value == null) return null
  const v = value.trim()
  return v === '' || v === '(not set)' ? null : v
}

/** Realtime rows → newest first. Noise events are dropped unless they are all there is. */
export function shapeLive(res: Ga4ReportResponse | undefined, now: Date): LiveRow[] {
  const rows: LiveRow[] = flattenRows(res)
    .map((r) => {
      const minutesAgo = Number.parseInt(r.dims.minutesAgo ?? '', 10)
      return {
        minutesAgo,
        time: minutesAgoToLimaTime(now, Number.isFinite(minutesAgo) ? minutesAgo : 0),
        event: r.dims.eventName ?? '',
        device: orNull(r.dims.deviceCategory),
        city: orNull(r.dims.city),
        count: r.mets.eventCount ?? 0,
      }
    })
    .filter((r) => Number.isFinite(r.minutesAgo) && r.event !== '')
  const meaningful = rows.filter((r) => !NOISE_EVENTS.has(r.event))
  const shown = meaningful.length > 0 ? meaningful : rows
  return [...shown].sort((a, b) => a.minutesAgo - b.minutesAgo)
}

const MINUTE_KEY = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/

/** Per-minute timeline grouped by Lima day, newest first. */
export function shapeHistory(res: Ga4ReportResponse | undefined, limit = HISTORY_LIMIT): HistorySection {
  const flat = flattenRows(res)
  const events: HistoryEvent[] = []
  for (const r of flat.slice(0, limit)) {
    const m = MINUTE_KEY.exec(r.dims.dateHourMinute ?? '')
    if (!m) continue
    events.push({
      key: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`,
      time: `${m[4]}:${m[5]}`,
      event: r.dims.eventName ?? '',
      city: orNull(r.dims.city),
      device: orNull(r.dims.deviceCategory),
      pagePath: orNull(r.dims.pagePath),
      linkText: orNull(r.dims['customEvent:link_text']),
      linkSection: orNull(r.dims['customEvent:link_section']),
      linkType: orNull(r.dims['customEvent:link_type']),
      count: r.mets.eventCount ?? 0,
    })
  }
  events.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0))
  const days: HistoryDay[] = []
  for (const e of events) {
    const day = e.key.slice(0, 10)
    const last = days[days.length - 1]
    if (last && last.day === day) last.events.push(e)
    else days.push({ day, events: [e] })
  }
  return { days, total: events.length, truncated: flat.length >= limit }
}
