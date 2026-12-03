import { describe, expect, it } from "vitest";
import { automationUpdates, validAppointmentStageId } from "./automation-settings";

const next = (auto: boolean) => ({
  ai_auto_move: true,
  auto_create_from_whatsapp: auto,
  appointment_stage_id: null,
});

describe("automationUpdates", () => {
  it("turns off auto-create on the other pipeline when enabling it here", () => {
    const r = automationUpdates("p1", next(true), [
      { id: "p2", auto_create_from_whatsapp: true },
      { id: "p3", auto_create_from_whatsapp: false },
      { id: "p1", auto_create_from_whatsapp: true },
    ]);
    expect(r.turnOffAutoCreateIds).toEqual(["p2"]);
    expect(r.pipelineUpdate).toEqual(next(true));
  });

  it("touches no other pipeline when auto-create stays off", () => {
    const r = automationUpdates("p1", next(false), [
      { id: "p2", auto_create_from_whatsapp: true },
    ]);
    expect(r.turnOffAutoCreateIds).toEqual([]);
  });
});

describe("validAppointmentStageId", () => {
  it("drops an appointment stage that no longer exists", () => {
    expect(validAppointmentStageId("gone", [{ id: "a" }])).toBeNull();
  });
  it("keeps an existing appointment stage", () => {
    expect(validAppointmentStageId("a", [{ id: "a" }])).toBe("a");
    expect(validAppointmentStageId(null, [{ id: "a" }])).toBeNull();
  });
});
