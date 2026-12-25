/**
 * The load test of the interface (issue 276, docs/lasttest.md): builds the web app, starts the real
 * server with it on a fresh database, sets up a made-up company with 2,000 encrypted entries and
 * measures in Chromium how the app feels with them, on a slowed-down and on this CPU.
 *
 *   bun run load:ui [--entries 2000] [--runs 3] [--json <file>] [--profile <dir>]
 *
 * It prints tables and writes every value as JSON. A missed target does not fail it: times depend
 * on the machine and on what else runs there, so this is no check for CI.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { startServer } from "../../server/src/testing/start-server.ts";
import { planVaults } from "./ui-load/entries.ts";
import { measure, PROFILES, type Subject } from "./ui-load/measure.ts";
import { rowsOf, tableOf } from "./ui-load/report.ts";
import { seedAccount } from "./ui-load/seed.ts";

const web = join(import.meta.dirname, "..");
const { values: options } = parseArgs({
  options: {
    entries: { type: "string", default: "2000" },
    runs: { type: "string", default: "3" },
    json: { type: "string", default: join(web, "../../test-results/ui-load.json") },
    profile: { type: "string" },
  },
});
const port = Number(process.env.KENNWORT_LOAD_PORT ?? 28770);
const SETUP_CODE = "ui-load-setup-code-not-for-production";

/** The build a release has; for CPU profiles one of its own whose functions keep their names */
const buildWeb = (profiles: string | undefined) => {
  const run = (...command: string[]) =>
    execFileSync("bun", command, { cwd: web, stdio: ["ignore", "ignore", "inherit"] });
  if (!profiles) {
    run("run", "build");
    return join(web, "dist");
  }
  const dist = join(profiles, "dist");
  run("--bun", "vite", "build", "--minify", "false", "--outDir", dist, "--emptyOutDir");
  run("scripts/build-worker.ts", dist);
  run("scripts/sign-release.ts", dist);
  return dist;
};

const serve = (webRoot: string) =>
  startServer(["bun", "src/main.ts"], port, 10_000, {
    KENNWORT_PUBLIC_URL: `http://localhost:${port}`,
    KENNWORT_SETUP_CODE: SETUP_CODE,
    KENNWORT_WEB_ROOT: webRoot,
    // Nothing of a made-up account asks anyone outside
    KENNWORT_PWNED_URL: "off",
    KENNWORT_UPDATE_CHECK: "false",
    KENNWORT_PUSH: "false",
  });

const machine = () => ({
  cpu: cpus()[0]?.model ?? "unknown",
  cores: cpus().length,
  /** Processes waiting for a CPU, over the last minute: above the cores, the times are too long */
  load: Math.round((loadavg()[0] ?? 0) * 10) / 10,
});

const measureAll = async (subject: Subject) => {
  const executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const results: { profile: string; slowdown: number; samples: object; rows: object }[] = [];
  try {
    for (const profile of PROFILES) {
      const samples = await measure(browser, subject, profile);
      const rows = rowsOf(samples, profile.id);
      console.log(`\n${profile.id}, CPU slowed down ${profile.slowdown}×\n\n${tableOf(rows)}`);
      results.push({ profile: profile.id, slowdown: profile.slowdown, samples, rows });
    }
    return { browser: browser.version(), results };
  } finally {
    await browser.close();
  }
};

const profiles = options.profile && resolve(options.profile);
if (profiles) mkdirSync(profiles, { recursive: true });
const webRoot = buildWeb(profiles);
const plans = planVaults(Number(options.entries));
const before = machine();
const { child, database } = await serve(webRoot);
try {
  const url = `http://localhost:${port}`;
  const seeding = performance.now();
  const device = await seedAccount(url, SETUP_CODE, plans);
  const seconds = Math.round((performance.now() - seeding) / 1000);
  console.log(`${options.entries} entries in ${plans.length} vaults, written in ${seconds} s`);
  const runs = Number(options.runs);
  const measured = await measureAll({ url, device, plans, runs, profiles });
  const file = resolve(options.json);
  mkdirSync(dirname(file), { recursive: true });
  const result = {
    date: new Date().toISOString(),
    machine: { ...before, loadAfter: machine().load },
    entries: Number(options.entries),
    vaults: plans.length,
    runs,
    ...measured,
  };
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`\nload ${before.load} before, ${result.machine.loadAfter} after; values in ${file}`);
} finally {
  child.kill();
  rmSync(dirname(dirname(database)), { recursive: true, force: true });
}
