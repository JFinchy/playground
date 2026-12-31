import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "./src/global-setup.ts",
    include: ["test/**/*.test.ts"],
    // One stack of servers for every file, and some tools change server state.
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 120_000,
    // So that gate's matchers are registered on this run's `expect`.
    server: { deps: { inline: ["@gate/mcp"] } },
  },
});
