"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { createCoalescedRefresh } from "@/lib/pipelines/realtime-refresh";

/**
 * Live Pipelines board: listens to inserts/updates/deletes of the open
 * pipeline's deals (the bot creating or moving one, a teammate dragging a
 * card) and calls `onChange` once per burst. Needs `deals` in the
 * `supabase_realtime` publication (migration 098); RLS still applies, so a
 * member only receives their own account's deals.
 */
export function usePipelineRealtime(pipelineId: string | null | undefined, onChange: () => void) {
  // Latest callback without re-subscribing on every render.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (!pipelineId) return;
    const supabase = createClient();
    const coalesced = createCoalescedRefresh(() => onChangeRef.current());
    const channel = supabase
      .channel(`pipeline-deals:${pipelineId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "deals", filter: `pipeline_id=eq.${pipelineId}` },
        () => coalesced.trigger(),
      )
      .subscribe();

    return () => {
      coalesced.cancel();
      supabase.removeChannel(channel);
    };
  }, [pipelineId]);
}
