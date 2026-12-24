import { defineConfig } from "vitest/config";

// Only the tests of packages/crypto, for Stryker's mutation run (stryker.config.json)
// No time limit per test: a slow test on the busy runner would count as a kill. Stryker's own limit
// (stryker.config.json) ends the mutants that loop forever.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"], testTimeout: 0, hookTimeout: 0 },
});
