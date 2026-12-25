import { existsSync, mkdtempSync, readdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "./db/database.ts";
import { restoreDatabase } from "./operations/restore.ts";
import { startServer } from "./testing/start-server.ts";
import { SERVER_VERSION } from "./version.ts";

/** Starts a server that is to refuse this database and gives how it ended */
const refusedStart = (database: string) => {
  const child = Bun.spawnSync(["bun", "src/main.ts"], {
    cwd: join(import.meta.dirname, ".."),
    // A server that starts anyway would run forever
    timeout: 4000,
    env: {
      ...process.env,
      KENNWORT_PORT: "28100",
      KENNWORT_DATABASE: database,
      KENNWORT_AUTH_SECRET: "smoke-test-secret-of-at-least-32-chars",
    },
  });
  return { exitCode: child.exitCode, output: child.stdout.toString() };
};

describe("the server process", () => {
  it("starts with an empty database, migrates it and answers /health", async () => {
    const { child, database, response } = await startServer(
      ["bun", "src/main.ts"],
      28101 + Math.floor(Math.random() * 500),
    );
    try {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "ok", database: "ok" });
      expect(existsSync(database)).toBe(true);
    } finally {
      child.kill();
    }
  });

  it("exits with a clear message on a database a newer version migrated (#187)", () => {
    const database = join(mkdtempSync(join(tmpdir(), "kennwort-newer-")), "kennwort.db");
    const db = openDatabase(database);
    migrate(db);
    // What a later release leaves behind: one more migration and its own version
    db.$client.exec(
      `INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('of-a-later-release', 9999999999999);
       INSERT INTO server_keys (name, value, created_at) VALUES ('migrated-by', '99.1.0', 1)`,
    );
    db.$client.close();
    const { exitCode, output } = refusedStart(database);
    expect(exitCode).toBe(1);
    const lines = output.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "error",
      message: "the database was migrated by a newer Kennwort: start that version or a newer one",
      migratedBy: "99.1.0",
      serverVersion: SERVER_VERSION,
    });
    expect(output).not.toContain("listening");
  });

  it("does not start empty after a restore that was cut off, and says how to go on (#323)", () => {
    const dir = mkdtempSync(join(tmpdir(), "kennwort-cut-off-"));
    const database = join(dir, "kennwort.db");
    const db = openDatabase(database);
    migrate(db);
    db.$client.exec(
      `INSERT INTO companies (id, created_at) VALUES ('weber', 1);
       PRAGMA journal_mode = DELETE`,
    );
    db.$client.close();
    // Ended between the two renames of restoreDatabase
    const replaced = `${database}.replaced-1800000000000`;
    renameSync(database, replaced);
    const { exitCode, output } = refusedStart(database);
    expect(exitCode).toBe(1);
    expect(output).not.toContain("listening");
    expect(JSON.parse(output.trim())).toMatchObject({
      level: "error",
      message:
        "a restore was cut off and the database is missing: run restore again with the backup, or with the replaced file to go back",
      database,
      replaced,
    });
    expect(readdirSync(dir)).toEqual(["kennwort.db.replaced-1800000000000"]);
    // The way back the message names
    expect(restoreDatabase(replaced, database, { now: Date.now }).ok).toBe(true);
    const again = openDatabase(database);
    expect(again.$client.query("SELECT id FROM companies").all()).toEqual([{ id: "weber" }]);
    again.$client.close();
  });
});

describe("startServer", () => {
  it("kills a child that never starts listening", async () => {
    const started = startServer(["sleep", "30"], 28798, 300);
    await expect(started).rejects.toThrow("server did not start");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(Bun.spawnSync(["pgrep", "-fx", "sleep 30"]).stdout.toString().trim()).toBe("");
  });

  it("fails when its own server cannot start because the port is taken", async () => {
    const port = 28601 + Math.floor(Math.random() * 90);
    const other = Bun.serve({ port, fetch: () => Response.json({ status: "ok", database: "ok" }) });
    try {
      await expect(startServer(["bun", "src/main.ts"], port)).rejects.toThrow(
        "server exited with 1",
      );
    } finally {
      other.stop(true);
    }
  });
});
