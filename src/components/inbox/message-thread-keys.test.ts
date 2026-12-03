import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(__dirname, "message-thread.tsx"), "utf8");

describe("MessageThread banners", () => {
  // Sibling banners keyed by the same conversation id made React warn
  // "two children with the same key" and could drop one of them.
  it("gives each per-conversation banner its own key", () => {
    const keys = [...src.matchAll(/key=\{([^}]*conversation\.id[^}]*)\}/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(1);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
