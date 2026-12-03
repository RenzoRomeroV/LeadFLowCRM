import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import messages from '../../../messages/es.json'
import { DeltaBadge } from './kpi-tile'
import { ReplyQueueCard } from './reply-queue-card'
import type { DashboardOverview } from '@/lib/dashboard/overview'

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="America/Lima">
      {node}
    </NextIntlClientProvider>,
  )

describe('DeltaBadge', () => {
  it('shows a custom label (e.g. "13 min") instead of the percentage when given one', () => {
    const html = wrap(<DeltaBadge change={{ percent: 12596, trend: 'up', tone: 'bad' }} label="13 min" />)
    expect(html).toContain('13 min')
    expect(html).not.toContain('12596')
  })

  it('keeps the percentage when no label is given', () => {
    const html = wrap(<DeltaBadge change={{ percent: 20, trend: 'up', tone: 'good' }} />)
    expect(html).toContain('20%')
  })
})

describe('ReplyQueueCard', () => {
  it('replaces the raw "[Unsupported message type …]" preview with a friendly label', () => {
    const now = Date.parse('2026-11-28T12:00:00Z')
    const data = {
      replyTargetMinutes: 5,
      replies: { team: [] },
      attention: {
        queue: [
          {
            conversationId: 'c1',
            contactName: null,
            contactPhone: '447974905044',
            avatarUrl: null,
            preview: '[Unsupported message type: unsupported — Message type is currently not supported.]',
            waitingSince: '2026-11-28T11:00:00Z',
            windowClosesAt: '2026-11-29T11:00:00Z',
            assignedAgentId: null,
            handedOff: false,
          },
        ],
      },
    } as unknown as DashboardOverview
    const html = wrap(<ReplyQueueCard data={data} now={now} />)
    expect(html).not.toContain('Unsupported message type')
    expect(html).toContain(messages.Dashboard.overview.queue.unsupported)
  })
})
