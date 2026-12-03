import { describe, it, expect } from "vitest";
import { latestEventByDeal, isBotMove, undoTarget, actorName } from "./stage-events";
import type { DealStageEvent } from "@/types";

function ev(p: Partial<DealStageEvent>): DealStageEvent {
  return {
    id: "e",
    account_id: "a",
    deal_id: "d1",
    from_stage_id: "s1",
    to_stage_id: "s2",
    actor: "ai",
    actor_user_id: null,
    reason: null,
    created_at: "2026-01-01T10:00:00Z",
    ...p,
  };
}

describe("stage-events", () => {
  it("picks the newest event per deal", () => {
    const m = latestEventByDeal([
      ev({ id: "old", created_at: "2026-01-01T10:00:00Z" }),
      ev({ id: "new", created_at: "2026-01-02T10:00:00Z" }),
      ev({ id: "other", deal_id: "d2" }),
    ]);
    expect(m.get("d1")?.id).toBe("new");
    expect(m.get("d2")?.id).toBe("other");
    expect(m.size).toBe(2);
  });

  it("treats ai and system as bot moves, user as not", () => {
    expect(isBotMove(ev({ actor: "ai" }))).toBe(true);
    expect(isBotMove(ev({ actor: "system" }))).toBe(true);
    expect(isBotMove(ev({ actor: "user" }))).toBe(false);
    expect(isBotMove(undefined)).toBe(false);
  });

  it("undo returns the previous stage of the last bot move", () => {
    expect(undoTarget([ev({})], { stage_id: "s2" })).toBe("s1");
  });

  it("no undo for the creation event (no previous stage)", () => {
    expect(undoTarget([ev({ from_stage_id: null })], { stage_id: "s2" })).toBeNull();
  });

  it("no undo when a person moved it after the bot", () => {
    const events = [
      ev({ id: "bot", created_at: "2026-01-01T10:00:00Z" }),
      ev({ id: "me", actor: "user", from_stage_id: "s2", to_stage_id: "s3", created_at: "2026-01-02T10:00:00Z" }),
    ];
    expect(undoTarget(events, { stage_id: "s3" })).toBeNull();
  });

  it("no undo when the deal is no longer in the stage the bot put it in", () => {
    expect(undoTarget([ev({})], { stage_id: "s9" })).toBeNull();
  });
});

describe("actorName", () => {
  const profiles = [
    { id: "prof-1", user_id: "auth-1", full_name: "Ana", email: "ana@x.com" },
    { id: "prof-2", user_id: "auth-2", full_name: "", email: "bob@x.com" },
  ];
  it("matches the profile by auth user id (not profile id)", () => {
    expect(actorName(ev({ actor: "user", actor_user_id: "auth-1" }), profiles)).toBe("Ana");
    expect(actorName(ev({ actor: "user", actor_user_id: "auth-2" }), profiles)).toBe("bob@x.com");
    expect(actorName(ev({ actor: "user", actor_user_id: "prof-1" }), profiles)).toBeNull();
  });
  it("returns null when there is no matching profile", () => {
    expect(actorName(ev({ actor: "user", actor_user_id: null }), profiles)).toBeNull();
  });
});
