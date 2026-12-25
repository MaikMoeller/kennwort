/**
 * The compiled `kennwort` and a real server for the integration tests (K-606): the CLI as a release
 * builds it, the server from its source with an empty database in memory.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

export const SETUP_CODE = "setup-code-of-weber-haustechnik";
const root = join(import.meta.dirname, "..", "..", "..");

export const compileCli = (binary: string) => {
  const built = spawnSync(
    "bun",
    [
      "build",
      "--compile",
      "--minify",
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      "apps/cli/src/main.ts",
      "--outfile",
      binary,
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (built.status !== 0) throw new Error(`compile failed: ${built.stderr}`);
};

const waitForHealth = async (url: string, deadline: number): Promise<void> => {
  const answer = await fetch(`${url}/health`).catch(() => undefined);
  if (answer?.ok) return;
  if (Date.now() > deadline) throw new Error("server did not start");
  await new Promise((resolve) => setTimeout(resolve, 100));
  return waitForHealth(url, deadline);
};

/** A server on this port of localhost; the caller stops it */
export const startWeberServer = async (port: number): Promise<ChildProcess> => {
  const url = `http://localhost:${port}`;
  const server = spawn("bun", ["apps/server/src/main.ts"], {
    cwd: root,
    env: {
      ...process.env,
      KENNWORT_PORT: String(port),
      KENNWORT_DATABASE: ":memory:",
      KENNWORT_LOG_LEVEL: "warn",
      KENNWORT_PUBLIC_URL: url,
      KENNWORT_AUTH_SECRET: "cli-test-only-secret-cli-test-only-secret",
      KENNWORT_SETUP_CODE: SETUP_CODE,
      KENNWORT_PWNED_URL: "off",
      KENNWORT_PUSH: "false",
    },
    stdio: "ignore",
  });
  await waitForHealth(url, Date.now() + 20_000);
  return server;
};
