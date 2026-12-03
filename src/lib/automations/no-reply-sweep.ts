import type { SupabaseClient } from '@supabase/supabase-js'
import type { Automation } from '@/types'
import { runAutomationOnce } from './engine'

const TAG = '[automations]'
const HOUR_MS = 3_600_000
/** Meta's customer-service window: free text is rejected past this. */
const WINDOW_MS = 24 * HOUR_MS
/** Max conversations processed per sweep (across all rules). */
const MAX_PER_RUN = 200

interface ConversationRow {
  id: string
  contact_id: string | null
  last_reply_at: string | null
  last_inbound_at: string | null
}

interface LastMessageRow {
  sender_type: string
  ai_generated: boolean | null
  status: string | null
  created_at: string
}

function validHours(config: unknown): number | null {
  const h = (config as { hours?: unknown } | null)?.hours
  return typeof h === 'number' && Number.isInteger(h) && h >= 1 && h <= 23 ? h : null
}

/**
 * `no_reply_timeout` sweep: for each active rule, finds the account's open
 * conversations whose LAST message is from the business (not failed) and
 * was sent between 24h and `hours` ago, then runs the automation once per
 * silence. Dedupe = insert into `automation_timeout_runs` (unique on
 * automation, conversation, anchor) before running; only the sweep whose
 * insert returned a row proceeds. Never throws.
 */
export async function sweepNoReplyTimeouts(
  db: SupabaseClient,
  now: Date,
): Promise<{ rules: number; due: number; fired: number }> {
  const result = { rules: 0, due: 0, fired: 0 }
  try {
    const { data: all, error } = await db
      .from('automations')
      .select('*')
      .eq('trigger_type', 'no_reply_timeout')
      .eq('is_active', true)
    if (error) {
      console.error(`${TAG} no-reply rules lookup failed`, error)
      return result
    }

    const rules = ((all ?? []) as Automation[]).filter(
      (a) => validHours(a.trigger_config) !== null,
    )
    result.rules = rules.length
    let budget = MAX_PER_RUN

    for (const automation of rules) {
      if (budget <= 0) break
      try {
        const hours = validHours(automation.trigger_config) as number
        const hi = new Date(now.getTime() - hours * HOUR_MS)
        const lo = new Date(now.getTime() - WINDOW_MS)

        const { data: convs, error: convErr } = await db
          .from('conversations')
          .select('id, contact_id, last_reply_at, last_inbound_at')
          .eq('account_id', automation.account_id)
          .eq('status', 'open')
          .gt('last_reply_at', lo.toISOString())
          .lte('last_reply_at', hi.toISOString())
          .order('last_reply_at', { ascending: true })
          .limit(budget)
        if (convErr) {
          console.error(`${TAG} no-reply conversations lookup failed`, convErr)
          continue
        }

        // Cheap pre-filter on the denormalised columns: the customer has not
        // written since the business's last reply.
        const candidates = ((convs ?? []) as ConversationRow[]).filter(
          (c) =>
            c.last_reply_at &&
            (!c.last_inbound_at ||
              new Date(c.last_inbound_at).getTime() < new Date(c.last_reply_at).getTime()),
        )
        if (candidates.length === 0) continue
        budget -= candidates.length

        // Once per silence: if this automation already fired for a
        // conversation and the customer has not written since, skip it. Our
        // own follow-up becomes the latest business message (a new anchor),
        // so without this it would re-fire every N hours.
        const { data: done } = await db
          .from('automation_timeout_runs')
          .select('conversation_id, anchor_at')
          .eq('automation_id', automation.id)
          .in(
            'conversation_id',
            candidates.map((c) => c.id),
          )
        const lastInbound = new Map(
          candidates.map((c) => [
            c.id,
            c.last_inbound_at ? new Date(c.last_inbound_at).getTime() : -Infinity,
          ]),
        )
        const handled = new Set<string>()
        for (const r of (done ?? []) as { conversation_id: string; anchor_at: string }[]) {
          if (new Date(r.anchor_at).getTime() > (lastInbound.get(r.conversation_id) ?? -Infinity)) {
            handled.add(r.conversation_id)
          }
        }

        for (const conv of candidates) {
          try {
            const { data: last } = await db
              .from('messages')
              .select('sender_type, ai_generated, status, created_at')
              .eq('conversation_id', conv.id)
              .order('created_at', { ascending: false })
              .limit(1)
            const msg = ((last ?? []) as LastMessageRow[])[0]
            if (!msg) continue
            const fromBusiness = msg.sender_type === 'agent' || msg.sender_type === 'bot' || !!msg.ai_generated
            if (!fromBusiness || msg.sender_type === 'customer' || msg.status === 'failed') continue

            const anchorMs = new Date(msg.created_at).getTime()
            if (anchorMs > hi.getTime() || anchorMs <= lo.getTime()) continue
            if (handled.has(conv.id)) continue
            result.due += 1

            const { data: claimed, error: claimErr } = await db
              .from('automation_timeout_runs')
              .upsert(
                {
                  automation_id: automation.id,
                  conversation_id: conv.id,
                  anchor_at: msg.created_at,
                },
                { onConflict: 'automation_id,conversation_id,anchor_at', ignoreDuplicates: true },
              )
              .select('automation_id')
            if (claimErr) {
              console.error(`${TAG} no-reply claim failed`, claimErr)
              continue
            }
            if (!claimed || claimed.length === 0) continue

            await runAutomationOnce(automation, {
              accountId: automation.account_id,
              triggerType: 'no_reply_timeout',
              contactId: conv.contact_id,
              context: { conversation_id: conv.id },
            })
            result.fired += 1
          } catch (err) {
            console.error(`${TAG} no-reply item failed`, err)
          }
        }
      } catch (err) {
        console.error(`${TAG} no-reply rule failed`, automation.id, err)
      }
    }
  } catch (err) {
    console.error(`${TAG} no-reply sweep failed`, err)
  }
  return result
}
