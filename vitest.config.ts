import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

// One run over the whole monorepo; packages keep their tests next to the code. Logic runs in Node,
// interfaces with Solid's compiler in a DOM. apps/server needs bun:sqlite and runs under `bun test`
// (root script "test").
const logic = ["packages/crypto", "packages/core", "apps/cli", "scripts"];
const interfaces = ["packages/ui", "packages/client", "apps/web", "apps/extension", "apps/mobile"];
const tests = (dirs: string[]) => dirs.map((dir) => `${dir}/**/*.test.{ts,tsx}`);

export default defineConfig({
  test: {
    projects: [
      { test: { name: "logic", include: tests(logic) } },
      {
        // The attacks and the sync once more with every record in a turn of its own (#293)
        test: {
          name: "in turns",
          include: tests(["packages/core/src/adversary", "packages/core/src/sync"]),
          exclude: ["**/turns.test.ts"],
          setupFiles: ["./vitest.in-turns.ts"],
        },
      },
      {
        plugins: [solid()],
        // Solid's dev build, whose diagnostics fail a test (vitest.solid-diagnostics.ts)
        resolve: { conditions: ["development", "browser"] },
        test: {
          name: "interface",
          include: tests(interfaces),
          environment: "happy-dom",
          setupFiles: ["./vitest.solid-diagnostics.ts"],
          // TanStack's Solid packages ship JSX source with extensionless imports (the "solid"
          // export condition): compiled by Vite like the app instead of loaded by Node
          server: { deps: { inline: [/@tanstack\/solid-/] } },
        },
      },
    ],
  },
});
