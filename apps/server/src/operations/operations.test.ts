import { Database } from "bun:sqlite";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../db/database.ts";
import { migrations } from "../db/migrations.gen.ts";
import { attachmentChunks, companies } from "../db/schema.ts";
import { backupDatabase, isIntact } from "./backup.ts";
import { parseCommand, runCommand } from "./command.ts";
import { lastBackupAt, recordBackup } from "./last-backup.ts";
import { interruptedRestore, restoreDatabase } from "./restore.ts";

const scratch = () => mkdtempSync(join(tmpdir(), "kennwort-ops-"));

/** A migrated database in WAL mode with one row, left open like a running server leaves it */
const liveDatabase = (dir: string) => {
  const path = join(dir, "data", "kennwort.db");
  mkdirSync(join(dir, "data"));
  const db = openDatabase(path);
  migrate(db);
  db.$client.exec("INSERT INTO companies (id, created_at) VALUES ('weber', 1)");
  // Like a server that shuts down: drizzle keeps statements, so close() alone leaves the WAL open
  const stop = () => {
    db.$client.exec("PRAGMA journal_mode = DELETE");
    db.$client.close();
  };
  return { path, db, stop };
};

const companyIds = (path: string) => {
  const db = new Database(path, { readonly: true });
  try {
    return (db.query("SELECT id FROM companies").all() as { id: string }[]).map((row) => row.id);
  } finally {
    db.close();
  }
};

describe("backupDatabase", () => {
  it("copies a database a server has open, whole, readable by the owner alone", () => {
    const dir = scratch();
    const { path, db } = liveDatabase(dir);
    try {
      const target = join(dir, "backups", "kennwort-1.db");
      const result = backupDatabase(path, target);
      expect(result.ok).toBe(true);
      expect(isIntact(target)).toBe(true);
      expect(companyIds(target)).toEqual(companyIds(path));
      expect(statSync(target).mode & 0o777).toBe(0o600);
      // The server goes on writing while and after the backup is taken
      db.$client.exec(`UPDATE companies SET created_at = 2`);
    } finally {
      db.$client.close();
    }
  });

  it("keeps the copy readable by the owner alone from its first byte, whatever the umask", () => {
    const dir = scratch();
    const { path, stop } = liveDatabase(dir);
    stop();
    const modes: number[] = [];
    const check = (partial: string) => {
      modes.push(statSync(partial).mode & 0o777);
      return isIntact(partial);
    };
    const before = process.umask(0);
    try {
      expect(backupDatabase(path, join(dir, "b.db"), { isIntact: check }).ok).toBe(true);
    } finally {
      process.umask(before);
    }
    expect(modes).toEqual([0o600]);
  });

  it("never overwrites a file that is there, and leaves no partial copy behind", () => {
    const dir = scratch();
    const { path, stop } = liveDatabase(dir);
    stop();
    const target = join(dir, "old.db");
    writeFileSync(target, "older backup");
    expect(backupDatabase(path, target)).toEqual({ ok: false, error: "target-exists" });
    expect(readFileSync(target, "utf8")).toBe("older backup");
  });

  it("refuses a database that is not there or only in memory", () => {
    const dir = scratch();
    expect(backupDatabase(join(dir, "none.db"), join(dir, "b.db")).ok).toBe(false);
    expect(backupDatabase(":memory:", join(dir, "b.db")).ok).toBe(false);
    expect(existsSync(join(dir, "b.db"))).toBe(false);
  });
});

describe("interruptedRestore (#323)", () => {
  const beside = (...names: string[]) => {
    const dir = scratch();
    for (const name of names) writeFileSync(join(dir, name), "");
    return { dir, database: join(dir, "kennwort.db") };
  };

  it("finds what a cut-off restore left where the database is missing, the newest replaced one", () => {
    const { dir, database } = beside("kennwort.db.replaced-999", "kennwort.db.replaced-1000");
    expect(interruptedRestore(database)).toEqual({
      replaced: join(dir, "kennwort.db.replaced-1000"),
    });
    // Cut off while copying onto a new server: there was no database to replace
    const fresh = beside("kennwort.db.restoring-0123456789ab");
    expect(interruptedRestore(fresh.database)).toEqual({ replaced: undefined });
  });

  it("finds nothing on a new server, beside a database or among files of other names", () => {
    expect(interruptedRestore(beside().database)).toBeUndefined();
    const whole = beside(
      "kennwort.db",
      "kennwort.db.replaced-1",
      "kennwort.db.restoring-0123456789ab",
    );
    expect(interruptedRestore(whole.database)).toBeUndefined();
    const others = beside(
      "other.db.replaced-1",
      "kennwort.db.replaced-old",
      "kennwort.db.restoring-x",
    );
    expect(interruptedRestore(others.database)).toBeUndefined();
    expect(interruptedRestore(":memory:")).toBeUndefined();
  });
});

describe("restoreDatabase", () => {
  const now = () => 1_800_000_000_000;

  it("puts a backup in place of a stopped server's database and keeps the old one", () => {
    const dir = scratch();
    const { path, db, stop } = liveDatabase(dir);
    const backup = join(dir, "backup.db");
    expect(backupDatabase(path, backup).ok).toBe(true);
    db.$client.exec("DELETE FROM companies");
    stop();
    const result = restoreDatabase(backup, path, { now });
    expect(result).toEqual({
      ok: true,
      value: { replaced: `${path}.replaced-${now()}`, migrations: migrations.length },
    });
    expect(companyIds(path)).toEqual(["weber"]);
    expect(companyIds(`${path}.replaced-${now()}`)).toEqual([]);
    // The restored database opens and migrates like any other
    const reopened = openDatabase(path);
    migrate(reopened);
    expect(reopened.select().from(companies).all()).toHaveLength(1);
    reopened.$client.close();
  });

  it("brings attached files back byte for byte, also those of many chunks (#195)", () => {
    const dir = scratch();
    const { path, db, stop } = liveDatabase(dir);
    const backup = join(dir, "backup.db");
    const chunks = [1, 2, 3, 4].map((byte) => Buffer.alloc(1024 * 1024 + 41, byte));
    db.$client.exec(
      `INSERT INTO vaults (id, company_id, created_at) VALUES ('buero', 'weber', 1);
       INSERT INTO attachments (id, vault_id, entry_id, length, created_by, created_at, claimed_at)
         VALUES ('file', 'buero', 'bank', 4194304, 'jonas', 1, 1)`,
    );
    for (const [idx, data] of chunks.entries())
      db.insert(attachmentChunks).values({ attachmentId: "file", idx, data }).run();
    expect(backupDatabase(path, backup).ok).toBe(true);
    db.$client.exec("DELETE FROM attachments");
    expect(db.select().from(attachmentChunks).all()).toEqual([]);
    stop();
    expect(restoreDatabase(backup, path, { now: Date.now }).ok).toBe(true);
    const restored = openDatabase(path);
    const kept = restored.select().from(attachmentChunks).orderBy(attachmentChunks.idx).all();
    restored.$client.close();
    expect(kept.map((row) => row.data.equals(chunks[row.idx] as Buffer))).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it("follows no link planted at its temporary name and writes nowhere else", () => {
    const dir = scratch();
    const { path, stop } = liveDatabase(dir);
    const backup = join(dir, "backup.db");
    expect(backupDatabase(path, backup).ok).toBe(true);
    stop();
    const elsewhere = join(dir, "elsewhere");
    writeFileSync(elsewhere, "untouched", { mode: 0o644 });
    symlinkSync(elsewhere, `${path}.restoring`);
    expect(restoreDatabase(backup, path, { now }).ok).toBe(true);
    expect(readFileSync(elsewhere, "utf8")).toBe("untouched");
    expect(statSync(elsewhere).mode & 0o777).toBe(0o644);
    expect(companyIds(path)).toEqual(["weber"]);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("restores into a fresh installation with no database yet", () => {
    const dir = scratch();
    const { path, stop } = liveDatabase(dir);
    stop();
    const fresh = join(dir, "fresh", "data", "kennwort.db");
    expect(restoreDatabase(path, fresh, { now }).ok).toBe(true);
    expect(companyIds(fresh)).toEqual(["weber"]);
  });

  it("refuses while a server has the database open", () => {
    const dir = scratch();
    const { path, db } = liveDatabase(dir);
    const backup = join(dir, "backup.db");
    expect(backupDatabase(path, backup).ok).toBe(true);
    try {
      expect(restoreDatabase(backup, path, { now })).toEqual({ ok: false, error: "in-use" });
    } finally {
      db.$client.close();
    }
  });

  it("refuses a damaged file, a database of something else and a newer schema", () => {
    const dir = scratch();
    const target = join(dir, "kennwort.db");
    const damaged = join(dir, "damaged.db");
    writeFileSync(damaged, "SQLite format 3\0 but nothing else");
    expect(restoreDatabase(damaged, target, { now })).toEqual({
      ok: false,
      error: "damaged-backup",
    });
    const other = join(dir, "other.db");
    new Database(other, { create: true }).exec("CREATE TABLE notes (text)");
    expect(restoreDatabase(other, target, { now })).toEqual({ ok: false, error: "not-kennwort" });
    const { path, stop } = liveDatabase(dir);
    stop();
    const older = { now, migrations: migrations.slice(0, -1) };
    expect(restoreDatabase(path, target, older)).toEqual({ ok: false, error: "newer-schema" });
    expect(restoreDatabase(join(dir, "none.db"), target, { now })).toEqual({
      ok: false,
      error: "no-backup",
    });
    expect(existsSync(target)).toBe(false);
  });
});

describe("parseCommand", () => {
  it("serves without arguments and knows health, status, backup and restore", () => {
    expect(parseCommand([])).toEqual({ kind: "serve" });
    expect(parseCommand(["health"])).toEqual({ kind: "health" });
    expect(parseCommand(["status"])).toEqual({ kind: "status" });
    expect(parseCommand(["backup", "/data/b.db"])).toEqual({ kind: "backup", file: "/data/b.db" });
    expect(parseCommand(["restore", "b.db"])).toEqual({ kind: "restore", file: "b.db" });
    expect(parseCommand(["verify", "b.db"])).toEqual({ kind: "verify", file: "b.db" });
    // What the server starts for its own backups (backup-process.ts)
    expect(parseCommand(["copy", "b.db"])).toEqual({ kind: "copy", file: "b.db" });
  });

  it("shows the usage for anything else", () => {
    for (const args of [
      ["backup"],
      ["restore", "a", "b"],
      ["health", "x"],
      ["status", "x"],
      ["serve"],
    ])
      expect(parseCommand(args)).toEqual({ kind: "usage" });
  });
});

describe("runCommand", () => {
  const lines: string[] = [];
  const printed: string[] = [];
  const deps = (
    env: Record<string, string>,
    fetch: (url: string, init?: RequestInit) => Promise<Response> = async () => new Response("{}"),
  ) => ({
    env,
    log: (_level: string, message: string) => void lines.push(message),
    print: (text: string) => void printed.push(text),
    fetch,
    now: () => 1_800_000_000_000,
  });

  it("starts the server for serve", async () => {
    expect(await runCommand({ kind: "serve" }, deps({}))).toBeUndefined();
  });

  it("checks /health on this machine's port", async () => {
    const asked: string[] = [];
    const healthy = async (url: string) => {
      asked.push(url);
      return new Response("{}");
    };
    expect(await runCommand({ kind: "health" }, deps({ KENNWORT_PORT: "8123" }, healthy))).toBe(0);
    expect(asked).toEqual(["http://127.0.0.1:8123/health"]);
    const down = async () => new Response("", { status: 503 });
    expect(await runCommand({ kind: "health" }, deps({}, down))).toBe(1);
    const refused = async () => Promise.reject(new Error("refused"));
    expect(await runCommand({ kind: "health" }, deps({}, refused))).toBe(1);
  });

  it("asks the operator's status on this machine with the token and prints it (#197)", async () => {
    const token = "operator-token-of-weber-haustechnik-2026";
    const asked: { url: string; authorization: string | null; redirect: unknown }[] = [];
    const server = async (url: string, init?: RequestInit) => {
      const authorization = new Headers(init?.headers).get("authorization");
      asked.push({ url, authorization, redirect: init?.redirect });
      return authorization === `Bearer ${token}`
        ? Response.json({ version: "1.2.3", companies: 2 })
        : Response.json({ error: "unauthenticated" }, { status: 401 });
    };
    const env = { KENNWORT_PORT: "8123", KENNWORT_OPERATOR_TOKEN: token };
    printed.length = 0;
    expect(await runCommand({ kind: "status" }, deps(env, server))).toBe(0);
    expect(asked).toEqual([
      // Straight to this machine, following nothing: the token goes nowhere else
      {
        url: "http://127.0.0.1:8123/operator/status",
        authorization: `Bearer ${token}`,
        redirect: "error",
      },
    ]);
    expect(printed.map((text) => JSON.parse(text))).toEqual([{ version: "1.2.3", companies: 2 }]);

    printed.length = 0;
    lines.length = 0;
    const wrong = { ...env, KENNWORT_OPERATOR_TOKEN: "another-token-of-at-least-32-characters" };
    expect(await runCommand({ kind: "status" }, deps(wrong, server))).toBe(1);
    // Without a token nothing is asked at all
    asked.length = 0;
    expect(await runCommand({ kind: "status" }, deps({}, server))).toBe(1);
    expect(asked).toEqual([]);
    const refused = async () => Promise.reject(new Error("refused"));
    expect(await runCommand({ kind: "status" }, deps(env, refused))).toBe(1);
    expect(printed).toEqual([]);
    expect(lines.join("\n")).not.toContain("token-of");
  });

  it("sends the token through no proxy: with one set for this machine it asks nothing (#197)", async () => {
    const token = "operator-token-of-weber-haustechnik-2026";
    const asked: string[] = [];
    const server = async (url: string) => {
      asked.push(url);
      return Response.json({ version: "1.2.3" });
    };
    const env = { KENNWORT_OPERATOR_TOKEN: token };
    // Bun's fetch sends even a request to 127.0.0.1 to the proxy of the environment
    const proxies = ["HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"];
    for (const name of proxies) {
      const through = { ...env, [name]: "http://proxy.example:3128" };
      expect(await runCommand({ kind: "status" }, deps(through, server)), name).toBe(1);
      for (const exempt of ["localhost", "example.de,10.0.0.0/8", ""])
        expect(
          await runCommand({ kind: "status" }, deps({ ...through, NO_PROXY: exempt }, server)),
        ).toBe(1);
    }
    expect(asked).toEqual([]);
    // Exempt by NO_PROXY, the request stays on this machine
    for (const name of ["NO_PROXY", "no_proxy"])
      for (const exempt of ["127.0.0.1", "localhost, 127.0.0.1 ,example.de", "*"]) {
        const direct = { ...env, HTTP_PROXY: "http://proxy.example:3128", [name]: exempt };
        expect(await runCommand({ kind: "status" }, deps(direct, server))).toBe(0);
      }
    expect(asked).toHaveLength(6);
  });

  it("sends the token through no proxy when NO_PROXY and no_proxy disagree (#197)", async () => {
    const asked: string[] = [];
    const server = async (url: string) => {
      asked.push(url);
      return Response.json({ version: "1.2.3" });
    };
    const proxied = {
      KENNWORT_OPERATOR_TOKEN: "operator-token-of-weber-haustechnik-2026",
      HTTP_PROXY: "http://proxy.example:3128",
    };
    // Bun's fetch reads no_proxy and, only without it, NO_PROXY: with both set, one exempting
    // 127.0.0.1 is not enough, the request with the token would go to the proxy
    for (const [upper, lower] of [
      ["127.0.0.1", "example.de"],
      ["example.de", "127.0.0.1"],
      ["*", "localhost"],
      ["127.0.0.1", ""],
    ])
      expect(
        await runCommand(
          { kind: "status" },
          deps({ ...proxied, NO_PROXY: upper as string, no_proxy: lower as string }, server),
        ),
        JSON.stringify({ upper, lower }),
      ).toBe(1);
    expect(asked).toEqual([]);
    const both = { ...proxied, NO_PROXY: "127.0.0.1", no_proxy: "localhost,127.0.0.1" };
    expect(await runCommand({ kind: "status" }, deps(both, server))).toBe(0);
    expect(asked).toHaveLength(1);
  });

  it("notes the time of a backup in the database it copied, not in the copy (#197)", async () => {
    const dir = scratch();
    const { path, db } = liveDatabase(dir);
    try {
      const file = join(dir, "b.db");
      expect(lastBackupAt(db)).toBeUndefined();
      expect(await runCommand({ kind: "backup", file }, deps({ KENNWORT_DATABASE: path }))).toBe(0);
      expect(lastBackupAt(db)).toBe(1_800_000_000_000);
      const copy = openDatabase(file);
      expect(lastBackupAt(copy)).toBeUndefined();
      copy.$client.close();
      // A backup that failed is not noted
      expect(await runCommand({ kind: "backup", file }, deps({ KENNWORT_DATABASE: path }))).toBe(1);
      expect(recordBackup(join(dir, "none", "kennwort.db"), 5)).toBe(false);
    } finally {
      db.$client.close();
    }
  });

  it("verifies a backup: whole ones pass, a damaged one is named, nothing is changed (#188)", async () => {
    const dir = scratch();
    const { path, stop } = liveDatabase(dir);
    stop();
    const file = join(dir, "b.db");
    expect(await runCommand({ kind: "backup", file }, deps({ KENNWORT_DATABASE: path }))).toBe(0);
    const reasons: (string | undefined)[] = [];
    const verify = async (target: string) => {
      const logged: { message: string; fields: Record<string, unknown> | undefined }[] = [];
      const code = await runCommand(
        { kind: "verify", file: target },
        // Without any setting: verify needs neither the database nor a secret
        { ...deps({}), log: (_level, message, fields) => void logged.push({ message, fields }) },
      );
      reasons.push(logged[0]?.fields?.reason as string | undefined);
      return { code, message: logged[0]?.message };
    };
    const before = readFileSync(file);
    expect(await verify(file)).toEqual({ code: 0, message: "backup intact" });
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(readdirSync(dir).sort()).toEqual(["b.db", "data"]);

    // Damaged in the middle, as a bad disk or a broken transfer leaves it
    const damaged = join(dir, "damaged.db");
    const bytes = Buffer.from(before);
    bytes.fill(0xff, 4096 + 100, 4096 * 3);
    writeFileSync(damaged, bytes);
    expect(await verify(damaged)).toEqual({ code: 1, message: "backup not usable" });
    const cut = join(dir, "cut.db");
    writeFileSync(cut, before.subarray(0, before.length - 4096 * 2));
    expect(await verify(cut)).toEqual({ code: 1, message: "backup not usable" });
    const other = join(dir, "other.db");
    new Database(other, { create: true }).exec("CREATE TABLE notes (text)");
    expect(await verify(other)).toEqual({ code: 1, message: "backup not usable" });
    expect(await verify(join(dir, "none.db"))).toEqual({ code: 1, message: "backup not usable" });
    expect(reasons).toEqual([
      undefined,
      "damaged-backup",
      "damaged-backup",
      "not-kennwort",
      "no-backup",
    ]);
  });

  it("backs up and restores the configured database, without the auth secret", async () => {
    const dir = scratch();
    const { path, stop } = liveDatabase(dir);
    stop();
    const env = { KENNWORT_DATABASE: path };
    const file = join(dir, "b.db");
    expect(await runCommand({ kind: "backup", file }, deps(env))).toBe(0);
    expect(await runCommand({ kind: "backup", file }, deps(env))).toBe(1);
    expect(await runCommand({ kind: "restore", file }, deps(env))).toBe(0);
    expect(await runCommand({ kind: "usage" }, deps(env))).toBe(2);
  });
});
