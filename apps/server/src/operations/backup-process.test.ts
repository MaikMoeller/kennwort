// #195: attached files make the database large, and a copy of a gigabyte takes seconds in which a
// server that makes it itself answers nobody. So another process of the same program makes it.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../db/database.ts";
import { isIntact } from "./backup.ts";
import { backupInProcess, selfCommand } from "./backup-process.ts";
import { lastBackupAt } from "./last-backup.ts";

const main = join(import.meta.dirname, "..", "main.ts");
const command = [process.execPath, main];

const setup = () => {
  const root = mkdtempSync(join(tmpdir(), "kennwort-process-"));
  const database = join(root, "kennwort.db");
  const db = openDatabase(database);
  migrate(db);
  db.$client.exec("INSERT INTO companies (id, created_at) VALUES ('weber', 1)");
  return { root, database, db, target: join(root, "backups", "kennwort-20261211T030000Z.db") };
};

describe("a backup in a process of its own (#195)", () => {
  it("writes a whole backup while this process goes on, and leaves the note of the time to it", async () => {
    const { database, db, target } = setup();
    const ticks: number[] = [];
    const timer = setInterval(() => ticks.push(performance.now()), 5);
    const result = await backupInProcess({ command })(database, target);
    clearInterval(timer);
    expect(result).toEqual({ ok: true });
    expect(isIntact(target)).toBe(true);
    // A process takes far longer to start than a tick: this one was free meanwhile
    expect(ticks.length).toBeGreaterThan(3);
    // Two processes writing at once could make one of the server's own writes fail
    expect(lastBackupAt(db)).toBeUndefined();
  });

  it("gives the reason of a backup that failed", async () => {
    const { root, database, target } = setup();
    mkdirSync(join(root, "backups"));
    writeFileSync(target, "older backup");
    const backup = backupInProcess({ command });
    expect(await backup(database, target)).toEqual({ ok: false, error: "target-exists" });
    writeFileSync(join(root, "a-file"), "");
    expect(await backup(database, join(root, "a-file", "backups", "b.db"))).toEqual({
      ok: false,
      error: "not-writable",
    });
  });

  it("ends with the server: no copy goes on after it stopped", async () => {
    const { root, database, target } = setup();
    const ending = new AbortController();
    const running = backupInProcess({ command, signal: ending.signal })(database, target);
    ending.abort();
    expect((await running).ok).toBe(false);
    expect(existsSync(target)).toBe(false);
    expect(readdirSync(root)).not.toContain("backups");
  });

  it("is given the database's path and no secret of the server", async () => {
    const { root, database } = setup();
    const script = join(root, "env.ts");
    writeFileSync(
      script,
      "console.log(JSON.stringify({ reason: Object.keys(process.env).filter((k) => k.startsWith('KENNWORT_')).join() })); process.exit(1);",
    );
    process.env.KENNWORT_AUTH_SECRET = "a-secret-of-at-least-thirty-two-characters";
    try {
      const backup = backupInProcess({ command: [process.execPath, script] });
      expect(await backup(database, join(root, "b.db"))).toEqual({
        ok: false,
        error: "KENNWORT_DATABASE",
      });
    } finally {
      delete process.env.KENNWORT_AUTH_SECRET;
    }
  });
});

describe("selfCommand", () => {
  it("is the compiled binary alone, or Bun with the source it runs", () => {
    expect(selfCommand("/app/kennwort-server", "/$bunfs/root/kennwort-server")).toEqual([
      "/app/kennwort-server",
    ]);
    expect(selfCommand("/usr/bin/bun", "/src/main.ts")).toEqual(["/usr/bin/bun", "/src/main.ts"]);
  });
});
