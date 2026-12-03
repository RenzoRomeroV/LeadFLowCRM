/**
 * Publicidad "Ranking": which posts and which networks bring the most sales
 * and leads, in a date range. Built on buildAdPerformance (same lead and
 * last-touch sale rules as Rendimiento) plus where each lead came from and
 * when. Pure.
 */
import { buildAdPerformance, type AdPerformance, type AdSpendRow, type AttributionRow, type DealRow } from './ad-performance'

export type Channel = 'facebook' | 'instagram' | 'organic' | 'facebook_ad' | 'instagram_ad'

export const CHANNELS: Channel[] = ['facebook', 'instagram', 'facebook_ad', 'instagram_ad', 'organic']

export interface RankAttribution extends AttributionRow {
  media_type: string | null
  source_url: string | null
}

/**
 * Organic posts are recorded as organic_facebook / organic_instagram
 * (older rows: organic_post, network unknown). Anything else came from
 * Meta's Click-to-WhatsApp referral: an ad, on the network of its link.
 */
export function channelOf(row: { media_type: string | null; source_url: string | null }): Channel {
  if (row.media_type === 'organic_facebook') return 'facebook'
  if (row.media_type === 'organic_instagram') return 'instagram'
  if (row.media_type?.startsWith('organic')) return 'organic'
  return /instagram\.com/i.test(row.source_url ?? '') ? 'instagram_ad' : 'facebook_ad'
}

export interface RankingItem extends AdPerformance {
  rank: number
  /** Leads (distinct contacts) per network. */
  channels: Partial<Record<Channel, number>>
  firstLeadAt: string | null
  lastLeadAt: string | null
}

export interface ChannelTotal {
  channel: Channel
  leads: number
  won: number
}

export function buildRanking(
  attributions: RankAttribution[],
  deals: DealRow[],
  spend: AdSpendRow[],
  opts: { now: Date; from?: Date; to?: Date },
): { items: RankingItem[]; byChannel: ChannelTotal[] } {
  const inRange = attributions.filter((a) => {
    const at = new Date(a.captured_at)
    return (!opts.from || at >= opts.from) && (!opts.to || at <= opts.to)
  })

  const contactsByAdChannel = new Map<string, Map<Channel, Set<string>>>()
  const datesByAd = new Map<string, { first: string; last: string }>()
  const contactsByChannel = new Map<Channel, Set<string>>()
  const lastTouch = new Map<string, { channel: Channel; at: string }>()

  for (const a of inRange) {
    const channel = channelOf(a)
    const byChannel = contactsByAdChannel.get(a.ad_id) ?? new Map<Channel, Set<string>>()
    contactsByAdChannel.set(a.ad_id, byChannel)
    const set = byChannel.get(channel) ?? new Set<string>()
    set.add(a.contact_id)
    byChannel.set(channel, set)

    const dates = datesByAd.get(a.ad_id)
    datesByAd.set(a.ad_id, {
      first: !dates || a.captured_at < dates.first ? a.captured_at : dates.first,
      last: !dates || a.captured_at > dates.last ? a.captured_at : dates.last,
    })

    const channelContacts = contactsByChannel.get(channel) ?? new Set<string>()
    channelContacts.add(a.contact_id)
    contactsByChannel.set(channel, channelContacts)

    const touch = lastTouch.get(a.contact_id)
    if (!touch || a.captured_at > touch.at) lastTouch.set(a.contact_id, { channel, at: a.captured_at })
  }

  const items = buildAdPerformance(inRange, deals, spend, opts.now)
    .sort((x, y) => y.wonCount - x.wonCount || y.leadsCount - x.leadsCount || y.interestedCount - x.interestedCount)
    .map((ad, i) => ({
      ...ad,
      rank: i + 1,
      channels: Object.fromEntries(
        [...(contactsByAdChannel.get(ad.adId) ?? new Map<Channel, Set<string>>())].map(([c, s]) => [c, s.size]),
      ) as Partial<Record<Channel, number>>,
      firstLeadAt: datesByAd.get(ad.adId)?.first ?? null,
      lastLeadAt: datesByAd.get(ad.adId)?.last ?? null,
    }))

  const wonByChannel = new Map<Channel, number>()
  for (const deal of deals) {
    if (deal.status !== 'won') continue
    const touch = lastTouch.get(deal.contact_id)
    if (touch) wonByChannel.set(touch.channel, (wonByChannel.get(touch.channel) ?? 0) + 1)
  }
  const byChannel = CHANNELS.filter((c) => contactsByChannel.has(c)).map((channel) => ({
    channel,
    leads: contactsByChannel.get(channel)!.size,
    won: wonByChannel.get(channel) ?? 0,
  }))

  return { items, byChannel }
}

export type RankingPeriod = 'month' | 'lastMonth' | 'days90' | 'all'

/** Today's date in Lima (UTC-5, no DST) as YYYY-MM-DD parts. */
function limaToday(now: Date): { y: number; m: number; d: number } {
  const lima = new Date(now.getTime() - 5 * 60 * 60 * 1000)
  return { y: lima.getUTCFullYear(), m: lima.getUTCMonth(), d: lima.getUTCDate() }
}

const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)

/** The from/to days (Lima) of a period; none for 'all'. */
export function periodRange(period: RankingPeriod, now = new Date()): { from?: string; to?: string } {
  const { y, m, d } = limaToday(now)
  if (period === 'month') return { from: ymd(y, m, 1), to: ymd(y, m, d) }
  if (period === 'lastMonth') return { from: ymd(y, m - 1, 1), to: ymd(y, m, 0) }
  if (period === 'days90') return { from: ymd(y, m, d - 89), to: ymd(y, m, d) }
  return {}
}
