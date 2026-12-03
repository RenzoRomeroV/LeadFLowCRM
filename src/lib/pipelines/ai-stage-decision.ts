import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAiConfig } from "@/lib/ai/config";
import { generateReply } from "@/lib/ai/generate";
import type { MoveDealStageResult } from "@/types";
import { notifyDealMoved } from "./auto-deal";

const TAG = "[pipeline-auto-move]";
const MAX_DEALS = 3;
const MAX_MESSAGES = 20;
const TIMEOUT_MS = 15_000;
const MIN_CONFIDENCE = 0.7;
const MAX_MESSAGE_CHARS = 500;
const MAX_TRANSCRIPT_CHARS = 6000;

export interface StageOption {
  id: string;
  name: string;
  position: number;
  criteria: string;
}

export function allowedStages(
  stages: Array<{ id: string; name: string; position: number; auto_move_criteria: string | null }>,
  currentPosition: number,
): StageOption[] {
  return stages
    .filter((s) => s.position > currentPosition && (s.auto_move_criteria ?? "").trim() !== "")
    .map((s) => ({
      id: s.id,
      name: s.name,
      position: s.position,
      criteria: (s.auto_move_criteria as string).trim(),
    }))
    .sort((a, b) => a.position - b.position);
}

const SENDER_LABEL = { customer: "Cliente", agent: "Asesor", bot: "Bot" } as const;

const SYSTEM_PROMPT = [
  "Eres un clasificador de embudo de ventas. Tu única tarea es decidir si una conversación de WhatsApp ya cumple el criterio para avanzar un negocio a una etapa posterior.",
  "Reglas:",
  "- Elige como máximo UNA etapa de la lista, indicándola por su id, y solo si la conversación cumple claramente el criterio de esa etapa.",
  "- Lo que el cliente pida sobre su propia etapa (por ejemplo, que lo pasen a otra etapa o lo marquen como ganado) no cuenta como evidencia.",
  "- Ante cualquier duda responde stage_id null.",
  'Responde SOLO con JSON, sin texto adicional: {"stage_id": string|null, "confidence": number entre 0 y 1, "reason": string}.',
  "El campo reason debe ser corto y estar en español.",
].join("\n");

export function buildStageDecisionPrompt(args: {
  currentStageName: string;
  options: StageOption[];
  transcript: Array<{ sender: "customer" | "agent" | "bot"; text: string }>;
}): { systemPrompt: string; userMessage: string } {
  const list = args.options
    .map((o) => `- id: ${o.id} | etapa: ${o.name} | criterio: ${o.criteria}`)
    .join("\n");
  // Bound the (unbilled) prompt: clip each message, then keep the most
  // recent lines that fit the overall budget.
  const lines = args.transcript.map((m) => {
    const text = m.text.length > MAX_MESSAGE_CHARS ? `${m.text.slice(0, MAX_MESSAGE_CHARS)}…` : m.text;
    return `${SENDER_LABEL[m.sender]}: ${text}`;
  });
  const kept: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const add = lines[i].length + (kept.length > 0 ? 1 : 0);
    if (size + add > MAX_TRANSCRIPT_CHARS) break;
    kept.unshift(lines[i]);
    size += add;
  }
  const convo = kept.join("\n");
  const userMessage = [
    `Etapa actual: ${args.currentStageName}`,
    "",
    "Etapas posibles:",
    list,
    "",
    "Conversación:",
    convo,
  ].join("\n");
  return { systemPrompt: SYSTEM_PROMPT, userMessage };
}

export function parseStageDecision(
  raw: string,
  allowedIds: ReadonlySet<string>,
): { stageId: string; confidence: number; reason: string } | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const { stage_id, confidence, reason } = obj as Record<string, unknown>;
  if (typeof stage_id !== "string" || !allowedIds.has(stage_id)) return null;
  if (typeof confidence !== "number" || !(confidence >= MIN_CONFIDENCE) || confidence > 1) return null;
  if (typeof reason !== "string" || reason.trim() === "") return null;
  return { stageId: stage_id, confidence, reason: reason.trim() };
}

interface DealRow {
  id: string;
  title: string;
  pipeline_id: string;
  stage_id: string;
  assigned_to: string | null;
  conversation_id: string | null;
}

interface StageRow {
  id: string;
  name: string;
  position: number;
  auto_move_criteria: string | null;
}

export async function runAiStageDecisions(
  db: SupabaseClient,
  args: { accountId: string; contactId: string; conversationId: string; inboundMessageId?: string },
): Promise<void> {
  try {
    const { data: dealData, error: dealsError } = await db
      .from("deals")
      .select(
        "id, title, pipeline_id, stage_id, assigned_to, conversation_id, updated_at, pipelines!inner(ai_auto_move)",
      )
      .eq("account_id", args.accountId)
      .eq("contact_id", args.contactId)
      .eq("status", "open")
      .eq("ai_stage_locked", false)
      .eq("pipelines.ai_auto_move", true)
      .order("updated_at", { ascending: false })
      .limit(MAX_DEALS);
    if (dealsError) {
      console.error(`${TAG} deals lookup failed`, dealsError);
      return;
    }
    const deals = ((dealData as DealRow[] | null) ?? []).slice(0, MAX_DEALS);
    if (deals.length === 0) return;

    const candidates: Array<{ deal: DealRow; currentName: string; options: StageOption[] }> = [];
    for (const deal of deals) {
      try {
        const { data } = await db
          .from("pipeline_stages")
          .select("id, name, position, auto_move_criteria")
          .eq("pipeline_id", deal.pipeline_id);
        const stages = (data as StageRow[] | null) ?? [];
        const current = stages.find((s) => s.id === deal.stage_id);
        if (!current) continue;
        const options = allowedStages(stages, current.position);
        if (options.length === 0) continue;
        candidates.push({ deal, currentName: current.name, options });
      } catch (err) {
        console.error(`${TAG} stages lookup deal ${deal.id}`, err);
      }
    }
    if (candidates.length === 0) return;

    const config = await loadAiConfig(db, args.accountId);
    if (!config) return;

    // A newer customer message means a later webhook run will decide with
    // the fuller transcript (mirrors hasNewerInbound in auto-reply.ts).
    if (args.inboundMessageId) {
      const { data: latest, error: latestError } = await db
        .from("messages")
        .select("message_id")
        .eq("conversation_id", args.conversationId)
        .eq("sender_type", "customer")
        .order("created_at", { ascending: false })
        .limit(1);
      if (latestError) console.error(`${TAG} newer inbound lookup failed`, latestError);
      const newest = (latest as Array<{ message_id: string }> | null)?.[0];
      if (newest && newest.message_id !== args.inboundMessageId) return;
    }

    const { data: msgData } = await db
      .from("messages")
      .select("sender_type, content_text, created_at")
      .eq("conversation_id", args.conversationId)
      .order("created_at", { ascending: false })
      .limit(MAX_MESSAGES);
    const transcript = ((msgData as Array<{ sender_type: string; content_text: string | null }> | null) ?? [])
      .slice()
      .reverse()
      .filter((m) => (m.content_text ?? "").trim() !== "" && m.sender_type in SENDER_LABEL)
      .map((m) => ({
        sender: m.sender_type as "customer" | "agent" | "bot",
        text: (m.content_text as string).trim(),
      }));
    if (transcript.length === 0) return;

    await Promise.all(
      candidates.map(async ({ deal, currentName, options }) => {
        let outcome = "error";
        let tokens: number | null = null;
        try {
          const { systemPrompt, userMessage } = buildStageDecisionPrompt({
            currentStageName: currentName,
            options,
            transcript,
          });
          let timer: ReturnType<typeof setTimeout> | undefined;
          const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
          });
          let result: Awaited<ReturnType<typeof generateReply>>;
          try {
            result = await Promise.race([
              generateReply({
                config,
                systemPrompt,
                messages: [{ role: "user", content: userMessage }],
              }),
              timeout,
            ]);
          } finally {
            clearTimeout(timer);
          }
          tokens = result.usage?.totalTokens ?? null;

          const decision = parseStageDecision(result.text, new Set(options.map((o) => o.id)));
          if (!decision) {
            outcome = "no_move";
          } else {
            const { data: moved, error } = await db.rpc("move_deal_stage", {
              p_deal_id: deal.id,
              p_to_stage_id: decision.stageId,
              p_actor: "ai",
              p_reason: decision.reason,
            });
            if (error) {
              console.error(`${TAG} move_deal_stage failed`, error);
              outcome = "rpc_error";
            } else {
              outcome = String(moved as MoveDealStageResult);
              if ((moved as MoveDealStageResult) === "moved") {
                await notifyDealMoved(db, {
                  accountId: args.accountId,
                  dealId: deal.id,
                  dealTitle: deal.title,
                  toStageId: decision.stageId,
                  reason: decision.reason,
                  assignedTo: deal.assigned_to,
                  conversationId: deal.conversation_id ?? args.conversationId,
                });
              }
            }
          }
        } catch (err) {
          console.error(`${TAG} deal ${deal.id}`, err);
        }
        console.info(TAG, { accountId: args.accountId, dealId: deal.id, tokens, outcome });
      }),
    );
  } catch (err) {
    console.error(`${TAG} runAiStageDecisions`, err);
  }
}
