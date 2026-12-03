import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // `new URL(...).pathname` left a leading "/" in front of the drive letter on Windows
    // ("/C:/Users/...") — not a valid filesystem path there, so every file importing
    // "@app-messages" failed to resolve (64 test files errored out before running a single
    // test; this never showed up in CI because it runs on Linux). fileURLToPath() normalizes
    // per-platform instead of exposing the raw URL pathname.
    alias: { "@app-messages": fileURLToPath(new URL("./messages/en.json", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // Dummy secrets — encryption.ts / webhook-signature.ts read these
    // at module load. Tests never hit a real Meta/Supabase service, so
    // any 32-byte hex / non-empty string will do; keep them lexically
    // identical to the CI build env so behaviour matches.
    env: {
      ENCRYPTION_KEY:
        "0000000000000000000000000000000000000000000000000000000000000000",
      META_APP_SECRET: "test-meta-app-secret",
    },
    clearMocks: true,
  },
});
