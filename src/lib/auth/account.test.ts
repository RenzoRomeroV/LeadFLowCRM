import { afterEach, describe, expect, it, vi } from "vitest";

// getCurrentAccount resolves the caller's account context. The
// regression this file guards (issue #294): account loading must NOT
// depend on a PostgREST embedded FK join (`accounts!inner`), because a
// stale schema cache makes that embed fail hard and blanks the whole
// context. It must instead read the profile and then the account with
// two plain point queries.

// ------------------------------------------------------------
// Chainable Supabase query-builder mock. Each `.from(table)` hands back
// a thenable builder pre-loaded with the result queued for that table,
// so we can assert which tables were queried and with what filters.
// ------------------------------------------------------------
interface BuilderCall {
  table: string;
  columns?: string;
  eqArgs: [string, unknown][];
}

function makeClient(opts: {
  user: { id: string } | null;
  userErr?: unknown;
  byTable: Record<string, { data: unknown; error: unknown }>;
}) {
  const calls: BuilderCall[] = [];

  const from = (table: string) => {
    const call: BuilderCall = { table, eqArgs: [] };
    calls.push(call);
    const builder = {
      select(columns: string) {
        call.columns = columns;
        return builder;
      },
      eq(col: string, val: unknown) {
        call.eqArgs.push([col, val]);
        return builder;
      },
      maybeSingle() {
        return Promise.resolve(
          opts.byTable[table] ?? { data: null, error: null },
        );
      },
    };
    return builder;
  };

  return {
    calls,
    client: {
      auth: {
        getUser: () =>
          Promise.resolve({
            data: { user: opts.user },
            error: opts.userErr ?? null,
          }),
      },
      from,
    },
  };
}

const createClient = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => createClient(),
}));

const mockCookieStore = { get: vi.fn() };
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(mockCookieStore),
}));

const { getCurrentAccount, UnauthorizedError, ForbiddenError } = await import(
  "./account"
);
const { buildMfaCookieToken, MFA_COOKIE_NAME } = await import("./mfa-cookie");

afterEach(() => {
  vi.clearAllMocks();
  mockCookieStore.get.mockReset();
  mockCookieStore.get.mockReturnValue(undefined);
});

describe("getCurrentAccount", () => {
  it("resolves context via a plain accounts lookup, not an embedded join", async () => {
    const { client, calls } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: { data: { id: "acct-1", name: "Acme" }, error: null },
      },
    });
    createClient.mockReturnValue(client);

    const ctx = await getCurrentAccount();

    expect(ctx).toMatchObject({
      userId: "user-1",
      accountId: "acct-1",
      role: "owner",
      account: { id: "acct-1", name: "Acme" },
    });

    // Two queries: profiles by user_id, then accounts by id. Neither
    // selects an embedded relationship — the regression guard.
    expect(calls.map((c) => c.table)).toEqual(["profiles", "accounts"]);
    expect(calls[0].columns).not.toMatch(/accounts!/);
    expect(calls[0].eqArgs).toEqual([["user_id", "user-1"]]);
    expect(calls[1].columns).not.toMatch(/accounts!/);
    expect(calls[1].eqArgs).toEqual([["id", "acct-1"]]);
  });

  it("throws UnauthorizedError when there is no session", async () => {
    const { client } = makeClient({ user: null, byTable: {} });
    createClient.mockReturnValue(client);
    await expect(getCurrentAccount()).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it("maps a profiles query error to 'Could not load account context'", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: { data: null, error: { code: "PGRST200" } },
      },
    });
    createClient.mockReturnValue(client);
    await expect(getCurrentAccount()).rejects.toThrow(
      "Could not load account context",
    );
  });

  it("maps an accounts query error to 'Could not load account context'", async () => {
    // The exact #294 shape if the embed were still in play, but now on
    // the decoupled accounts lookup: profile resolves, account read errors.
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "admin" },
          error: null,
        },
        accounts: { data: null, error: { code: "PGRST200" } },
      },
    });
    createClient.mockReturnValue(client);
    const err = await getCurrentAccount().catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenError);
    expect(err.message).toBe("Could not load account context");
  });

  it("rejects a profile not linked to an account", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: { data: { account_id: null, account_role: null }, error: null },
      },
    });
    createClient.mockReturnValue(client);
    await expect(getCurrentAccount()).rejects.toThrow(
      "Profile is not linked to an account",
    );
  });

  it("rejects an account_id that resolves to no readable account", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "viewer" },
          error: null,
        },
        accounts: { data: null, error: null },
      },
    });
    createClient.mockReturnValue(client);
    await expect(getCurrentAccount()).rejects.toThrow(
      "Profile is not linked to an account",
    );
  });

  it("exposes leads_web_user_id as account.leadsWebUserId (RQ2026-1004)", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: { id: "acct-1", name: "Acme", leads_web_user_id: "user-9" },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);

    const ctx = await getCurrentAccount();

    expect(ctx.account.leadsWebUserId).toBe("user-9");
  });

  it("defaults leadsWebUserId to null when unset", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: { id: "acct-1", name: "Acme", leads_web_user_id: null },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);

    const ctx = await getCurrentAccount();

    expect(ctx.account.leadsWebUserId).toBeNull();
  });

  it("rejects a suspended account (RQ2026-1003)", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: {
            id: "acct-1",
            name: "Acme",
            leads_web_user_id: null,
            suspended_at: "2026-01-01T00:00:00.000Z",
            deleted_at: null,
          },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);

    await expect(getCurrentAccount()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects a soft-deleted account (RQ2026-1003)", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: {
            id: "acct-1",
            name: "Acme",
            leads_web_user_id: null,
            suspended_at: null,
            deleted_at: "2026-01-01T00:00:00.000Z",
          },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);

    await expect(getCurrentAccount()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("resolves normally when suspended_at/deleted_at are both null", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: {
            id: "acct-1",
            name: "Acme",
            leads_web_user_id: null,
            suspended_at: null,
            deleted_at: null,
          },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);

    await expect(getCurrentAccount()).resolves.toMatchObject({ accountId: "acct-1" });
  });

  it("rejects an mfa_required account with no mfa cookie (RQ2026-1003 Fase E)", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: {
            id: "acct-1",
            name: "Acme",
            leads_web_user_id: null,
            suspended_at: null,
            deleted_at: null,
            mfa_required: true,
          },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);
    mockCookieStore.get.mockReturnValue(undefined);

    await expect(getCurrentAccount()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("resolves when mfa_required is true and a valid mfa cookie is present", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: {
            id: "acct-1",
            name: "Acme",
            leads_web_user_id: null,
            suspended_at: null,
            deleted_at: null,
            mfa_required: true,
          },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);
    const token = buildMfaCookieToken("user-1", Math.floor(Date.now() / 1000), process.env.ENCRYPTION_KEY!);
    mockCookieStore.get.mockReturnValue({ name: MFA_COOKIE_NAME, value: token });

    await expect(getCurrentAccount()).resolves.toMatchObject({ accountId: "acct-1" });
  });

  it("rejects a cookie that was signed for a different user", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: {
            id: "acct-1",
            name: "Acme",
            leads_web_user_id: null,
            suspended_at: null,
            deleted_at: null,
            mfa_required: true,
          },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);
    const token = buildMfaCookieToken("someone-else", Math.floor(Date.now() / 1000), process.env.ENCRYPTION_KEY!);
    mockCookieStore.get.mockReturnValue({ name: MFA_COOKIE_NAME, value: token });

    await expect(getCurrentAccount()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("resolves normally regardless of cookie when mfa_required is false", async () => {
    const { client } = makeClient({
      user: { id: "user-1" },
      byTable: {
        profiles: {
          data: { account_id: "acct-1", account_role: "owner" },
          error: null,
        },
        accounts: {
          data: {
            id: "acct-1",
            name: "Acme",
            leads_web_user_id: null,
            suspended_at: null,
            deleted_at: null,
            mfa_required: false,
          },
          error: null,
        },
      },
    });
    createClient.mockReturnValue(client);
    mockCookieStore.get.mockReturnValue(undefined);

    await expect(getCurrentAccount()).resolves.toMatchObject({ accountId: "acct-1" });
  });
});
