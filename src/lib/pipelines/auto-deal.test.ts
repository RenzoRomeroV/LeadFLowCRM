import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureDealForInbound, moveDealsOnAppointment, notifyDealMoved } from "./auto-deal";

type Row = Record<string, unknown>;

interface MockState {
  rpcCalls: { fn: string; args: Row }[];
  rpcResult: (fn: string, args: Row) => { data: unknown; error: unknown } | Promise<never>;
  tables: Record<string, Row[] | Row | null>;
  inserts: { table: string; payload: Row[] }[];
  filters: { table: string; filters: unknown[][] }[];
  errors?: Record<string, { message: string }>;
}

function makeDb(state: MockState) {
  const from = (table: string) => {
    const filters: unknown[][] = [];
    let isInsert = false;
    const finish = () => {
      if (isInsert) return { data: null, error: null };
      state.filters.push({ table, filters });
      const err = state.errors?.[table];
      if (err) return { data: null, error: err };
      return { data: state.tables[table] ?? null, error: null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      insert: (payload: Row | Row[]) => {
        isInsert = true;
        state.inserts.push({ table, payload: Array.isArray(payload) ? payload : [payload] });
        return chain;
      },
      eq: (...a: unknown[]) => (filters.push(["eq", ...a]), chain),
      in: (...a: unknown[]) => (filters.push(["in", ...a]), chain),
      not: (...a: unknown[]) => (filters.push(["not", ...a]), chain),
      maybeSingle: () => {
        const d = finish().data;
        return Promise.resolve({ data: Array.isArray(d) ? (d[0] ?? null) : d, error: state.errors?.[table] ?? null });
      },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve(finish()).then(res, rej),
    };
    return chain;
  };
  const rpc = (fn: string, args: Row) => {
    state.rpcCalls.push({ fn, args });
    return Promise.resolve(state.rpcResult(fn, args));
  };
  return { from, rpc } as unknown as SupabaseClient;
}

let state: MockState;
let db: SupabaseClient;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  state = {
    rpcCalls: [],
    rpcResult: () => ({ data: null, error: null }),
    tables: {},
    inserts: [],
    filters: [],
  };
  db = makeDb(state);
});
afterEach(() => vi.restoreAllMocks());

const base = {
  accountId: "acc",
  contactId: "c1",
  conversationId: "conv",
  contactName: "Ana",
  contactPhone: "+51999",
  ownerUserId: "u1",
};

describe("ensureDealForInbound", () => {
  it("calls create_inbound_deal with the contact name as title", async () => {
    state.rpcResult = () => ({ data: "deal-1", error: null });
    const id = await ensureDealForInbound(db, base);
    expect(id).toBe("deal-1");
    expect(state.rpcCalls).toEqual([
      {
        fn: "create_inbound_deal",
        args: {
          p_account_id: "acc",
          p_contact_id: "c1",
          p_conversation_id: "conv",
          p_title: "Ana",
          p_user_id: "u1",
        },
      },
    ]);
  });

  it('falls back to the phone, then to "WhatsApp"', async () => {
    await ensureDealForInbound(db, { ...base, contactName: "  " });
    await ensureDealForInbound(db, { ...base, contactName: null, contactPhone: null });
    expect(state.rpcCalls[0].args.p_title).toBe("+51999");
    expect(state.rpcCalls[1].args.p_title).toBe("WhatsApp");
  });

  it("returns null and does not notify when the contact already has an open deal", async () => {
    state.rpcResult = () => ({ data: null, error: null });
    expect(await ensureDealForInbound(db, base)).toBeNull();
    expect(state.inserts.filter((i) => i.table === "notifications")).toHaveLength(0);
  });

  it("never throws when the rpc fails", async () => {
    state.rpcResult = () => ({ data: null, error: { message: "boom" } });
    expect(await ensureDealForInbound(db, base)).toBeNull();
    state.rpcResult = () => Promise.reject(new Error("net"));
    expect(await ensureDealForInbound(db, base)).toBeNull();
  });
});

describe("moveDealsOnAppointment", () => {
  const deals = [
    { id: "d1", title: "Ana", pipeline_id: "p", conversation_id: "conv", assigned_to: "u1", pipelines: { appointment_stage_id: "s1" } },
    { id: "d2", title: "Ana 2", pipeline_id: "p2", conversation_id: null, assigned_to: "u2", pipelines: [{ appointment_stage_id: "s2" }] },
  ];
  const args = { accountId: "acc", contactId: "c1", startIso: "2026-12-01T15:00:00Z" };

  it("moves each open deal to its appointment stage as system with the date in the reason", async () => {
    state.tables.deals = deals;
    state.rpcResult = () => ({ data: "not_forward", error: null });
    await moveDealsOnAppointment(db, args);
    const moves = state.rpcCalls.filter((c) => c.fn === "move_deal_stage");
    expect(moves).toHaveLength(2);
    expect(moves[0].args).toMatchObject({ p_deal_id: "d1", p_to_stage_id: "s1", p_actor: "system" });
    expect(moves[1].args).toMatchObject({ p_deal_id: "d2", p_to_stage_id: "s2" });
    expect(String(moves[0].args.p_reason)).toContain("Agendó una cita para el");
  });

  it("formats the reason in the given timezone (default America/Lima)", async () => {
    state.tables.deals = deals;
    state.rpcResult = () => ({ data: "not_forward", error: null });
    await moveDealsOnAppointment(db, { ...args, startIso: "2026-12-01T03:30:00Z" });
    await moveDealsOnAppointment(db, { ...args, startIso: "2026-12-01T03:30:00Z" }, "Asia/Tokyo");
    const reasons = state.rpcCalls.filter((c) => c.fn === "move_deal_stage").map((c) => String(c.args.p_reason));
    expect(reasons[0]).toMatch(/30 nov.? 2026/);
    expect(reasons[2]).toMatch(/1 dic.? 2026/);
  });

  it("notifies only the deals that actually moved", async () => {
    state.tables.deals = deals;
    state.tables.pipeline_stages = { name: "Cita" };
    state.tables.profiles = { user_id: "u1-auth" };
    state.rpcResult = (_fn, a) => ({ data: a.p_deal_id === "d1" ? "moved" : "not_forward", error: null });
    await moveDealsOnAppointment(db, args);
    const notes = state.inserts.filter((i) => i.table === "notifications");
    expect(notes).toHaveLength(1);
    expect(notes[0].payload[0].user_id).toBe("u1-auth");
  });

  it("never throws", async () => {
    state.rpcResult = () => Promise.reject(new Error("x"));
    state.tables.deals = deals;
    await expect(moveDealsOnAppointment(db, args)).resolves.toBeUndefined();
    const bad = {
      from: () => {
        throw new Error("db down");
      },
      rpc: vi.fn(),
    } as unknown as SupabaseClient;
    await expect(moveDealsOnAppointment(bad, args)).resolves.toBeUndefined();
  });
});

describe("notifyDealMoved", () => {
  const n = {
    accountId: "acc",
    dealId: "d1",
    dealTitle: "Ana",
    toStageId: "s1",
    reason: "Agendó una cita",
    assignedTo: "owner-profile" as string | null,
    conversationId: "conv" as string | null,
  };
  beforeEach(() => {
    state.tables.pipeline_stages = { name: "Cita agendada" };
  });
  const recipients = () =>
    state.inserts.filter((i) => i.table === "notifications").flatMap((i) => i.payload.map((p) => p.user_id));

  it("notifies the deal owner by auth user id (profiles.user_id), not profile id", async () => {
    state.tables.profiles = { user_id: "owner-auth" };
    await notifyDealMoved(db, n);
    expect(recipients()).toEqual(["owner-auth"]);
    const f = state.filters.find((x) => x.table === "profiles")!.filters;
    expect(f).toContainEqual(["eq", "id", "owner-profile"]);
  });

  it("falls back to the conversation assignee (already an auth user id)", async () => {
    state.tables.conversations = { assigned_agent_id: "agent-auth" };
    await notifyDealMoved(db, { ...n, assignedTo: null });
    expect(recipients()).toEqual(["agent-auth"]);
  });

  it("falls back to account owners and admins by auth user id", async () => {
    state.tables.conversations = { assigned_agent_id: null };
    state.tables.profiles = [
      { id: "po", user_id: "uo" },
      { id: "pa", user_id: "ua" },
    ];
    await notifyDealMoved(db, { ...n, assignedTo: null });
    expect(recipients()).toEqual(["uo", "ua"]);
    const f = state.filters.find((x) => x.table === "profiles")!.filters;
    expect(f).toContainEqual(["in", "account_role", ["owner", "admin"]]);
  });

  it('stores type deal_stage_moved, "🤖 <deal> → <stage>" and the reason', async () => {
    state.tables.profiles = { user_id: "owner-auth" };
    await notifyDealMoved(db, n);
    expect(state.inserts[0].payload[0]).toMatchObject({
      account_id: "acc",
      user_id: "owner-auth",
      type: "deal_stage_moved",
      title: "🤖 Ana → Cita agendada",
      body: "Agendó una cita",
      conversation_id: "conv",
    });
  });

  it("uses a title without the arrow when the stage name can't be resolved", async () => {
    state.tables.profiles = { user_id: "owner-auth" };
    state.tables.pipeline_stages = null;
    await notifyDealMoved(db, n);
    expect(state.inserts[0].payload[0].title).toBe("🤖 Ana");
  });

  it("logs lookup errors with the tag instead of ignoring them", async () => {
    state.errors = { conversations: { message: "boom" } };
    state.tables.profiles = [{ id: "po", user_id: "uo" }];
    await notifyDealMoved(db, { ...n, assignedTo: null });
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("[pipeline-auto-move]"),
      expect.anything(),
    );
  });
});
