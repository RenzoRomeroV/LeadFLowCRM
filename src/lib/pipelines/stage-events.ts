import type { Deal, DealStageEvent } from "@/types";

function time(e: DealStageEvent): number {
  return new Date(e.created_at).getTime();
}

/** Most recent stage event per deal_id. */
export function latestEventByDeal(
  events: DealStageEvent[],
): Map<string, DealStageEvent> {
  const map = new Map<string, DealStageEvent>();
  for (const e of events) {
    const cur = map.get(e.deal_id);
    if (!cur || time(e) > time(cur)) map.set(e.deal_id, e);
  }
  return map;
}

export function isBotMove(event: DealStageEvent | undefined): boolean {
  return event?.actor === "ai" || event?.actor === "system";
}

/**
 * Stage to go back to when the newest event is a bot/system move that the
 * deal still reflects. Creation events (no previous stage) can't be undone.
 */
export function undoTarget(
  events: DealStageEvent[],
  deal: Pick<Deal, "stage_id">,
): string | null {
  let last: DealStageEvent | undefined;
  for (const e of events) if (!last || time(e) > time(last)) last = e;
  if (!last || !isBotMove(last)) return null;
  if (!last.from_stage_id || last.to_stage_id !== deal.stage_id) return null;
  return last.from_stage_id;
}

/**
 * Display name of the person behind a manual event. `actor_user_id` is the
 * auth user id, so it is matched against `profiles.user_id` (not `id`).
 */
export function actorName(
  event: Pick<DealStageEvent, "actor_user_id">,
  profiles: Array<{ user_id: string; full_name?: string | null; email?: string | null }>,
): string | null {
  if (!event.actor_user_id) return null;
  const p = profiles.find((x) => x.user_id === event.actor_user_id);
  return p?.full_name || p?.email || null;
}
