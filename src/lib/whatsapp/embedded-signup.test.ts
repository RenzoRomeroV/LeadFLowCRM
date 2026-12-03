import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  discoverWabaIds,
  exchangeEmbeddedSignupCode,
  fetchWabaOwnerBusinessId,
  generateRegistrationPin,
  generateVerifyToken,
  pickPhoneNumber,
  pickWabaId,
} from "./embedded-signup";
import { MetaApiError } from "./meta-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("exchangeEmbeddedSignupCode", () => {
  it("never sends redirect_uri and returns the access_token", async () => {
    fetchMock.mockResolvedValue(json({ access_token: "TOK" }));
    const t = await exchangeEmbeddedSignupCode({ appId: "APP", appSecret: "SEC", code: "C" });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(t).toBe("TOK");
    expect(url).not.toContain("redirect_uri");
    expect(url).toContain("client_id=APP");
    expect(url).toContain("client_secret=SEC");
    expect(url).toContain("code=C");
  });
  it("throws MetaApiError on 400", async () => {
    fetchMock.mockResolvedValue(json({ error: { message: "bad", code: 100 } }, 400));
    await expect(
      exchangeEmbeddedSignupCode({ appId: "APP", appSecret: "SEC", code: "C" }),
    ).rejects.toBeInstanceOf(MetaApiError);
  });
});

describe("discoverWabaIds", () => {
  it("returns deduped whatsapp_business_management target ids", async () => {
    fetchMock.mockResolvedValue(
      json({
        data: {
          granular_scopes: [
            { scope: "whatsapp_business_management", target_ids: ["1", "2", "1"] },
            { scope: "whatsapp_business_messaging", target_ids: ["9"] },
          ],
        },
      }),
    );
    const ids = await discoverWabaIds({ appId: "APP", appSecret: "SEC", userToken: "U" });
    expect(ids).toEqual(["1", "2"]);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/debug_token");
    expect(decodeURIComponent(url)).toContain("access_token=APP|SEC");
  });
  it("returns [] without granular_scopes", async () => {
    fetchMock.mockResolvedValue(json({ data: {} }));
    expect(await discoverWabaIds({ appId: "A", appSecret: "S", userToken: "U" })).toEqual([]);
  });
});

describe("pickWabaId", () => {
  it("handles all cases", () => {
    expect(pickWabaId([], "x")).toEqual({ ok: false, reason: "no_waba" });
    expect(pickWabaId(["1"], null)).toEqual({ ok: true, wabaId: "1" });
    expect(pickWabaId(["1"], "999")).toEqual({ ok: true, wabaId: "1" });
    expect(pickWabaId(["1", "2"], "2")).toEqual({ ok: true, wabaId: "2" });
    expect(pickWabaId(["1", "2"], null)).toEqual({ ok: false, reason: "multiple_wabas" });
    expect(pickWabaId(["1", "2"], "3")).toEqual({ ok: false, reason: "multiple_wabas" });
  });
});

describe("pickPhoneNumber", () => {
  it("handles all cases", () => {
    expect(pickPhoneNumber([], null)).toEqual({ ok: false, reason: "no_phone_number" });
    expect(pickPhoneNumber([{ id: "p1" }], null)).toEqual({ ok: true, phoneNumberId: "p1" });
    expect(pickPhoneNumber([{ id: "p1" }, { id: "p2" }], "p2")).toEqual({
      ok: true,
      phoneNumberId: "p2",
    });
    expect(pickPhoneNumber([{ id: "p1" }, { id: "p2" }], "p3")).toEqual({
      ok: false,
      reason: "needs_choice",
    });
  });
});

describe("generators", () => {
  it("pin is 6 digits", () => {
    for (let i = 0; i < 200; i++) expect(generateRegistrationPin()).toMatch(/^\d{6}$/);
  });
  it("verify token is 64 hex", () => {
    expect(generateVerifyToken()).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("fetchWabaOwnerBusinessId", () => {
  it("returns id as string", async () => {
    fetchMock.mockResolvedValue(
      json({ owner_business_info: { id: 1289168282893299, name: "Solmit" } }),
    );
    expect(await fetchWabaOwnerBusinessId({ wabaId: "W", accessToken: "T" })).toBe(
      "1289168282893299",
    );
    expect(String(fetchMock.mock.calls[0][0])).toContain("fields=owner_business_info");
  });
  it("returns null when missing", async () => {
    fetchMock.mockResolvedValue(json({ id: "W" }));
    expect(await fetchWabaOwnerBusinessId({ wabaId: "W", accessToken: "T" })).toBeNull();
  });
});
