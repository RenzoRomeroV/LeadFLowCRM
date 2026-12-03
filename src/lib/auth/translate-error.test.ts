import { describe, expect, it } from "vitest";
import { supabaseAuthErrorKey } from "./translate-error";

describe("supabaseAuthErrorKey", () => {
  it("maps known Supabase Auth error messages to a LibErrors.supabaseAuth key", () => {
    expect(supabaseAuthErrorKey("Invalid login credentials")).toBe("invalidCredentials");
    expect(supabaseAuthErrorKey("Email not confirmed")).toBe("emailNotConfirmed");
    expect(supabaseAuthErrorKey("User already registered")).toBe("userAlreadyRegistered");
    expect(
      supabaseAuthErrorKey("New password should be different from the old password"),
    ).toBe("samePassword");
  });

  it("is case-insensitive and trims whitespace", () => {
    expect(supabaseAuthErrorKey("  invalid login credentials  ")).toBe("invalidCredentials");
    expect(supabaseAuthErrorKey("INVALID LOGIN CREDENTIALS")).toBe("invalidCredentials");
  });

  it("returns null for an unrecognized message so the caller can fall back to it", () => {
    expect(supabaseAuthErrorKey("Something totally new from Supabase")).toBeNull();
  });
});
