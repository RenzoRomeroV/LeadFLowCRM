import type { SupabaseClient } from "@supabase/supabase-js";
import type { MoveDealStageResult } from "@/types";

const TAG = "[pipeline-auto-move]";

export async function ensureDealForInbound(
  db: SupabaseClient,
  args: {
    accountId: string;
    contactId: string;
    conversationId: string;
    contactName: string | null;
    contactPhone: string | null;
    ownerUserId: string;
  },
): Promise<string | null> {
  try {
    const title = args.contactName?.trim() || args.contactPhone || "WhatsApp";
    const { data, error } = await db.rpc("create_inbound_deal", {
      p_account_id: args.accountId,
      p_contact_id: args.contactId,
      p_conversation_id: args.conversationId,
      p_title: title,
      p_user_id: args.ownerUserId,
    });
    if (error) {
      console.error(`${TAG} create_inbound_deal failed`, error);
      return null;
    }
    return (data as string | null) ?? null;
  } catch (err) {
    console.error(`${TAG} ensureDealForInbound`, err);
    return null;
  }
}

export async function notifyDealMoved(
  db: SupabaseClient,
  args: {
    accountId: string;
    dealId: string;
    dealTitle: string;
    toStageId: string;
    reason: string;
    assignedTo: string | null;
    conversationId: string | null;
  },
): Promise<void> {
  try {
    // notifications.user_id references auth.users(id). deals.assigned_to is a
    // profiles.id, so it must be mapped through profiles.user_id.
    let recipients: string[] = [];

    if (args.assignedTo) {
      const { data, error } = await db
        .from("profiles")
        .select("user_id")
        .eq("id", args.assignedTo)
        .maybeSingle();
      if (error) console.error(`${TAG} assignee lookup failed`, error);
      const userId = (data as { user_id: string | null } | null)?.user_id;
      if (userId) recipients = [userId];
    }

    if (recipients.length === 0 && args.conversationId) {
      // conversations.assigned_agent_id is already an auth user id.
      const { data, error } = await db
        .from("conversations")
        .select("assigned_agent_id")
        .eq("id", args.conversationId)
        .maybeSingle();
      if (error) console.error(`${TAG} conversation lookup failed`, error);
      const agent = (data as { assigned_agent_id: string | null } | null)?.assigned_agent_id;
      if (agent) recipients = [agent];
    }

    if (recipients.length === 0) {
      const { data, error } = await db
        .from("profiles")
        .select("user_id")
        .eq("account_id", args.accountId)
        .in("account_role", ["owner", "admin"]);
      if (error) console.error(`${TAG} admins lookup failed`, error);
      recipients = ((data as { user_id: string | null }[] | null) ?? [])
        .map((p) => p.user_id)
        .filter((id): id is string => !!id);
    }
    if (recipients.length === 0) return;

    const { data: stage, error: stageError } = await db
      .from("pipeline_stages")
      .select("name")
      .eq("id", args.toStageId)
      .maybeSingle();
    if (stageError) console.error(`${TAG} stage lookup failed`, stageError);
    const stageName = (stage as { name: string } | null)?.name ?? "";
    const title = stageName ? `🤖 ${args.dealTitle} → ${stageName}` : `🤖 ${args.dealTitle}`;

    const { error } = await db.from("notifications").insert(
      recipients.map((userId) => ({
        account_id: args.accountId,
        user_id: userId,
        type: "deal_stage_moved",
        conversation_id: args.conversationId,
        title,
        body: args.reason,
      })),
    );
    if (error) console.error(`${TAG} notification insert failed`, error);
  } catch (err) {
    console.error(`${TAG} notifyDealMoved`, err);
  }
}

interface OpenDealRow {
  id: string;
  title: string;
  conversation_id: string | null;
  assigned_to: string | null;
  pipelines:
    | { appointment_stage_id: string | null }
    | { appointment_stage_id: string | null }[]
    | null;
}

export async function moveDealsOnAppointment(
  db: SupabaseClient,
  args: { accountId: string; contactId: string; startIso: string },
  timezone: string = "America/Lima",
): Promise<void> {
  try {
    const { data, error } = await db
      .from("deals")
      .select("id, title, pipeline_id, conversation_id, assigned_to, pipelines!inner(appointment_stage_id)")
      .eq("account_id", args.accountId)
      .eq("contact_id", args.contactId)
      .eq("status", "open")
      .not("pipelines.appointment_stage_id", "is", null);
    if (error) {
      console.error(`${TAG} deals lookup failed`, error);
      return;
    }

    const when = new Intl.DateTimeFormat("es-PE", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(args.startIso));
    const reason = `Agendó una cita para el ${when}`;

    for (const deal of (data as OpenDealRow[] | null) ?? []) {
      try {
        const p = Array.isArray(deal.pipelines) ? deal.pipelines[0] : deal.pipelines;
        const stageId = p?.appointment_stage_id;
        if (!stageId) continue;
        const { data: result, error: rpcError } = await db.rpc("move_deal_stage", {
          p_deal_id: deal.id,
          p_to_stage_id: stageId,
          p_actor: "system",
          p_reason: reason,
        });
        if (rpcError) {
          console.error(`${TAG} move_deal_stage failed`, rpcError);
          continue;
        }
        if ((result as MoveDealStageResult) === "moved") {
          await notifyDealMoved(db, {
            accountId: args.accountId,
            dealId: deal.id,
            dealTitle: deal.title,
            toStageId: stageId,
            reason,
            assignedTo: deal.assigned_to,
            conversationId: deal.conversation_id,
          });
        }
      } catch (err) {
        console.error(`${TAG} moveDealsOnAppointment deal ${deal.id}`, err);
      }
    }
  } catch (err) {
    console.error(`${TAG} moveDealsOnAppointment`, err);
  }
}
