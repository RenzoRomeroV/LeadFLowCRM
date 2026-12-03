import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/ai/config", () => ({ loadAiConfig: vi.fn() }));
vi.mock("@/lib/ai/generate", () => ({ generateReply: vi.fn() }));
vi.mock("./auto-deal", () => ({ notifyDealMoved: vi.fn() }));

import { loadAiConfig } from "@/lib/ai/config";
import { generateReply } from "@/lib/ai/generate";
import { notifyDealMoved } from "./auto-deal";
import {
  allowedStages,
  buildStageDecisionPrompt,
  parseStageDecision,
  runAiStageDecisions,
} from "./ai-stage-decision";

type Row = Record<string, unknown>;

const stages = [
  { id: "s0", name: "Nuevo", position: 0, auto_move_criteria: null },
  { id: "s1", name: "Contactado", position: 1, auto_move_criteria: "ya hablamos" },
  { id: "s2", name: "Interesado", position: 2, auto_move_criteria: "pide precio" },
  { id: "s3", name: "Propuesta", position: 3, auto_move_criteria: "pide propuesta" },
  { id: "s4", name: "Ganado", position: 4, auto_move_criteria: "  " },
];

describe("allowedStages", () => {
  it("keeps only later stages with criteria, in order", () => {
    const res = allowedStages([...stages].reverse(), 1);
    expect(res.map((s) => s.id)).toEqual(["s2", "s3"]);
    expect(res[0]).toEqual({ id: "s2", name: "Interesado", position: 2, criteria: "pide precio" });
  });
});

describe("parseStageDecision", () => {
  const ids = new Set(["s2", "s3"]);
  const ok = '{"stage_id":"s2","confidence":0.85,"reason":"Pidió precio"}';

  it("accepts a valid decision above 0.7", () => {
    expect(parseStageDecision(ok, ids)).toEqual({ stageId: "s2", confidence: 0.85, reason: "Pidió precio" });
  });
  it("accepts JSON wrapped in a code block", () => {
    expect(parseStageDecision("Claro:\n```json\n" + ok + "\n```", ids)?.stageId).toBe("s2");
  });
  it("rejects a stage that is not allowed (e.g. Ganado asked by the customer)", () => {
    expect(parseStageDecision('{"stage_id":"s4","confidence":0.95,"reason":"x"}', ids)).toBeNull();
  });
  it("rejects confidence below 0.7", () => {
    expect(parseStageDecision('{"stage_id":"s2","confidence":0.69,"reason":"x"}', ids)).toBeNull();
  });
  it("rejects null stage, bad JSON, missing reason", () => {
    expect(parseStageDecision('{"stage_id":null,"confidence":0.9,"reason":"x"}', ids)).toBeNull();
    expect(parseStageDecision("no json", ids)).toBeNull();
    expect(parseStageDecision('{"stage_id":"s2","confidence":0.9}', ids)).toBeNull();
    expect(parseStageDecision('{"stage_id":"s2","confidence":0.9,"reason":"  "}', ids)).toBeNull();
    expect(parseStageDecision('{"stage_id":"s2","confidence":"alta","reason":"x"}', ids)).toBeNull();
  });
});

describe("buildStageDecisionPrompt", () => {
  it("lists only the allowed stages and labels the transcript", () => {
    const { systemPrompt, userMessage } = buildStageDecisionPrompt({
      currentStageName: "Contactado",
      options: allowedStages(stages, 1),
      transcript: [
        { sender: "customer", text: "hola" },
        { sender: "bot", text: "buenas" },
        { sender: "agent", text: "te ayudo" },
      ],
    });
    expect(systemPrompt).toContain("stage_id");
    expect(userMessage).toContain("s2");
    expect(userMessage).toContain("s3");
    expect(userMessage).not.toContain("s4");
    expect(userMessage).toContain("Cliente: hola");
    expect(userMessage).toContain("Bot: buenas");
    expect(userMessage).toContain("Asesor: te ayudo");
  });
});

interface Scenario {
  deals: Row[];
  stagesByPipeline: Record<string, Row[]>;
  messages: Row[];
  rpcResult: string;
  latestInbound?: string | null;
}

let sc: Scenario;
let fromCalls: string[];
let rpcCalls: { fn: string; args: Row }[];
let dealLimit: number | null;
let db: SupabaseClient;

function makeDb(): SupabaseClient {
  const from = (table: string) => {
    fromCalls.push(table);
    const eqs: Record<string, unknown> = {};
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (k: string, v: unknown) => ((eqs[k] = v), chain),
      order: () => chain,
      limit: (n: number) => {
        if (table === "deals") dealLimit = n;
        return chain;
      },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
        let data: unknown = null;
        if (table === "deals") data = sc.deals.slice(0, dealLimit ?? undefined);
        if (table === "pipeline_stages") data = sc.stagesByPipeline[eqs.pipeline_id as string] ?? [];
        if (table === "messages") {
          data =
            eqs.sender_type === "customer"
              ? sc.latestInbound === undefined || sc.latestInbound === null
                ? []
                : [{ message_id: sc.latestInbound }]
              : sc.messages;
        }
        return Promise.resolve({ data, error: null }).then(res, rej);
      },
    };
    return chain;
  };
  const rpc = (fn: string, args: Row) => {
    rpcCalls.push({ fn, args });
    return Promise.resolve({ data: sc.rpcResult, error: null });
  };
  return { from, rpc } as unknown as SupabaseClient;
}

const deal = (id: string): Row => ({
  id,
  title: `Deal ${id}`,
  pipeline_id: "p1",
  stage_id: "s1",
  assigned_to: null,
  conversation_id: "c1",
  updated_at: "2026-01-01",
});

const args = { accountId: "a1", contactId: "k1", conversationId: "c1" };
const decision = '{"stage_id":"s2","confidence":0.9,"reason":"Pidió precio"}';

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.mocked(loadAiConfig).mockReset();
  vi.mocked(generateReply).mockReset();
  vi.mocked(notifyDealMoved).mockReset();
  fromCalls = [];
  rpcCalls = [];
  dealLimit = null;
  sc = {
    deals: [deal("d1")],
    stagesByPipeline: { p1: stages },
    // newest first, as the query returns them
    messages: [
      { sender_type: "bot", content_text: "buenas", created_at: "2" },
      { sender_type: "customer", content_text: "hola", created_at: "1" },
      { sender_type: "customer", content_text: "", created_at: "0" },
    ],
    rpcResult: "moved",
  };
  vi.mocked(loadAiConfig).mockResolvedValue({ provider: "openai" } as never);
  vi.mocked(generateReply).mockResolvedValue({
    text: decision,
    handoff: false,
    usage: { totalTokens: 10 },
    toolCall: null,
  } as never);
  db = makeDb();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("buildStageDecisionPrompt limits", () => {
  it("truncates each message to 500 chars and caps the transcript at 6000 keeping the most recent", () => {
    const long = "x".repeat(2000);
    const transcript = Array.from({ length: 30 }, (_, i) => ({
      sender: "customer" as const,
      text: i === 29 ? "ULTIMO" : `${i}:${long}`,
    }));
    const { userMessage } = buildStageDecisionPrompt({
      currentStageName: "A",
      options: allowedStages(stages, 1),
      transcript,
    });
    const convo = userMessage.split("Conversación:" + String.fromCharCode(10))[1];
    expect(convo.length).toBeLessThanOrEqual(6000);
    expect(convo).toContain("ULTIMO");
    expect(convo).not.toContain("x".repeat(501));
    expect(convo).toContain("…");
    expect(convo).not.toContain("Cliente: 0:xxx");
  });
});

describe("runAiStageDecisions", () => {
  it("does not call the provider when the contact has no open, unlocked deal in an auto-move pipeline", async () => {
    sc.deals = [];
    await runAiStageDecisions(db, args);
    expect(loadAiConfig).not.toHaveBeenCalled();
    expect(generateReply).not.toHaveBeenCalled();
  });

  it("does not call the provider when no later stage has criteria", async () => {
    sc.stagesByPipeline = { p1: stages.map((s) => ({ ...s, auto_move_criteria: null })) };
    await runAiStageDecisions(db, args);
    expect(generateReply).not.toHaveBeenCalled();
  });

  it("does nothing when the AI config is missing or inactive", async () => {
    vi.mocked(loadAiConfig).mockResolvedValue(null);
    await runAiStageDecisions(db, args);
    expect(generateReply).not.toHaveBeenCalled();
    expect(rpcCalls).toHaveLength(0);
  });

  it("moves with actor ai and notifies when the decision is confident", async () => {
    await runAiStageDecisions(db, args);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe("move_deal_stage");
    expect(rpcCalls[0].args).toMatchObject({
      p_deal_id: "d1",
      p_to_stage_id: "s2",
      p_actor: "ai",
      p_reason: "Pidió precio",
    });
    expect(notifyDealMoved).toHaveBeenCalledTimes(1);
    const call = vi.mocked(generateReply).mock.calls[0][0];
    expect(call.messages).toHaveLength(1);
    expect(call.messages[0].content).toContain("Cliente: hola");
    expect(call.messages[0].content.indexOf("Cliente: hola")).toBeLessThan(
      call.messages[0].content.indexOf("Bot: buenas"),
    );
  });

  it("does not notify when move_deal_stage refuses (e.g. locked meanwhile)", async () => {
    sc.rpcResult = "locked";
    await runAiStageDecisions(db, args);
    expect(rpcCalls).toHaveLength(1);
    expect(notifyDealMoved).not.toHaveBeenCalled();
  });

  it("never throws when the provider fails or times out", async () => {
    vi.mocked(generateReply).mockRejectedValue(new Error("boom"));
    await expect(runAiStageDecisions(db, args)).resolves.toBeUndefined();
    expect(rpcCalls).toHaveLength(0);

    vi.useFakeTimers();
    vi.mocked(generateReply).mockReturnValue(new Promise(() => {}));
    const p = runAiStageDecisions(db, args);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(p).resolves.toBeUndefined();
    expect(rpcCalls).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never writes to ai_usage_log", async () => {
    await runAiStageDecisions(db, args);
    expect(fromCalls).not.toContain("ai_usage_log");
  });

  it("skips the decision when a newer inbound message exists", async () => {
    sc.latestInbound = "m-newer";
    await runAiStageDecisions(db, { ...args, inboundMessageId: "m-1" });
    expect(generateReply).not.toHaveBeenCalled();
    expect(rpcCalls).toHaveLength(0);
  });

  it("decides when the processed inbound is the newest", async () => {
    sc.latestInbound = "m-1";
    await runAiStageDecisions(db, { ...args, inboundMessageId: "m-1" });
    expect(generateReply).toHaveBeenCalledTimes(1);
  });

  it("evaluates the candidate deals concurrently", async () => {
    sc.deals = [deal("d1"), deal("d2"), deal("d3")];
    let inFlight = 0;
    let maxInFlight = 0;
    vi.mocked(generateReply).mockImplementation((async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return { text: decision, handoff: false, usage: { totalTokens: 1 }, toolCall: null };
    }) as never);
    await runAiStageDecisions(db, args);
    expect(maxInFlight).toBe(3);
  });

  it("evaluates at most 3 deals", async () => {
    sc.deals = [deal("d1"), deal("d2"), deal("d3"), deal("d4"), deal("d5")];
    await runAiStageDecisions(db, args);
    expect(dealLimit).toBe(3);
    expect(generateReply).toHaveBeenCalledTimes(3);
  });
});
