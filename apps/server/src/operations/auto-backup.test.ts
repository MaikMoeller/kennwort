import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../db/database.ts";
import type { NotifyEvent } from "../notifications/notify.ts";
import type { Timers } from "../updates/update-check.ts";
import {
  type BackupOutcome,
  type BackupSettings,
  backupName,
  pruneBackups,
  runBackupCycle,
  startBackups,
  TICK_MS,
} from "./auto-backup.ts";
import { backupDatabase, isIntact } from "./backup.ts";
import { lastBackupAt, recordBackup } from "./last-backup.ts";

const HOUR = 60 * 60 * 1000;
const START = Date.parse("2026-12-11T03:00:00Z");

/** Weber Haustechnik and a second company on one server, with a clock the test moves */
const setup = (overrides: Partial<BackupSettings> = {}) => {
  const root = mkdtempSync(join(tmpdir(), "kennwort-auto-"));
  const database = join(root, "data", "kennwort.db");
  mkdirSync(join(root, "data"));
  const db = openDatabase(database);
  migrate(db);
  db.$client.exec(
    `INSERT INTO companies (id, created_at) VALUES ('weber', 1), ('schmidt', 1);
     INSERT INTO accounts (id, company_id, role, created_at, left_at) VALUES
       ('jonas', 'weber', 'owner', 1, NULL), ('anna', 'weber', 'admin', 1, NULL),
       ('max', 'weber', 'member', 1, NULL), ('tim', 'weber', 'admin', 1, 5),
       ('sandra', 'schmidt', 'owner', 1, NULL), ('lea', 'schmidt', 'member', 1, NULL)`,
  );
  const clock = { now: START };
  const events: NotifyEvent[] = [];
  const lines: { level: string; message: string }[] = [];
  const settings: BackupSettings = {
    dir: join(root, "backups"),
    intervalMs: 24 * HOUR,
    keep: 3,
    maxAgeMs: 72 * HOUR,
    ...overrides,
  };
  const deps = {
    db,
    database,
    settings,
    backup: backupDatabase,
    notify: (event: NotifyEvent) => void events.push(event),
    now: () => clock.now,
    startedAt: START,
    log: (level: string, message: string) => void lines.push({ level, message }),
  };
  /** Timers on the test's clock: `advance` moves it and runs what falls due on the way */
  const every: { ms: number; run: () => unknown; next: number }[] = [];
  const timers: Timers = {
    after: (ms, run) =>
      void every.push({ ms: Number.POSITIVE_INFINITY, run, next: clock.now + ms }),
    every: (ms, run) => void every.push({ ms, run, next: clock.now + ms }),
  };
  const advance = async (ms: number) => {
    const end = clock.now + ms;
    for (;;) {
      const due = every.filter((timer) => timer.next <= end).sort((a, b) => a.next - b.next)[0];
      if (!due) break;
      clock.now = due.next;
      due.next += due.ms;
      await due.run();
    }
    clock.now = end;
  };
  const files = () =>
    existsSync(settings.dir ?? "") ? readdirSync(settings.dir ?? "").sort() : [];
  /** Who was told what, in no particular order of companies */
  const told = () =>
    events
      .map((event) => `${event.kind}:${event.companyId}:${[...event.recipients].sort()}`)
      .sort();
  return { root, db, database, deps, settings, clock, events, lines, timers, advance, files, told };
};

describe("automatic backups (#188)", () => {
  it("writes a backup every interval into the directory and deletes those past the retention", async () => {
    const { deps, timers, advance, files, settings, db } = setup();
    startBackups(deps, timers);
    expect(files()).toEqual([]);
    // The first one soon after the start, not a whole interval later
    await advance(TICK_MS);
    expect(files()).toEqual(["kennwort-20261211T030100Z.db"]);
    await advance(23 * HOUR);
    expect(files()).toHaveLength(1);
    await advance(HOUR);
    expect(files()).toEqual(["kennwort-20261211T030100Z.db", "kennwort-20261212T030100Z.db"]);
    await advance(24 * HOUR);
    expect(files()).toHaveLength(3);
    // The fourth and fifth push the oldest out: three stay
    await advance(48 * HOUR);
    expect(files()).toEqual([
      "kennwort-20261213T030100Z.db",
      "kennwort-20261214T030100Z.db",
      "kennwort-20261215T030100Z.db",
    ]);
    for (const name of files()) {
      const file = join(settings.dir ?? "", name);
      expect(isIntact(file)).toBe(true);
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(statSync(settings.dir ?? "").mode & 0o777).toBe(0o700);
    expect(lastBackupAt(db)).toBe(Date.parse("2026-12-15T03:01:00Z"));
  });

  it("writes none without a directory", async () => {
    const { deps, timers, advance, root, events } = setup({ dir: undefined, maxAgeMs: undefined });
    startBackups(deps, timers);
    await advance(10 * 24 * HOUR);
    expect(readdirSync(root).sort()).toEqual(["data"]);
    expect(events).toEqual([]);
  });

  it("counts a backup made by hand: the next automatic one comes an interval after it", async () => {
    const { deps, database, clock, files, advance, timers } = setup();
    expect(recordBackup(database, clock.now - HOUR)).toBe(true);
    startBackups(deps, timers);
    await advance(22 * HOUR);
    expect(files()).toEqual([]);
    await advance(HOUR + TICK_MS);
    expect(files()).toHaveLength(1);
  });

  it("names a backup after its moment in UTC, sortable as text", () => {
    expect(backupName(Date.parse("2026-01-02T03:04:05.678Z"))).toBe("kennwort-20260102T030405Z.db");
  });
});

describe("a backup that takes its time (#195)", () => {
  /** A backup in another process: it goes on until the test ends it */
  const slowly = () => {
    const calls: { target: string; end: (result: BackupOutcome) => void }[] = [];
    const backup = (_database: string, target: string) =>
      new Promise<BackupOutcome>((end) => void calls.push({ target, end }));
    return { calls, backup };
  };

  it("starts no second one while the first still runs, and notes the time it began", async () => {
    const { deps, timers, clock, db } = setup();
    const { calls, backup } = slowly();
    const looks: (() => unknown)[] = [];
    startBackups({ ...deps, backup }, { ...timers, every: (_ms, run) => void looks.push(run) });
    const first = looks[0]?.();
    clock.now = START + 30 * TICK_MS;
    await looks[0]?.();
    expect(calls).toHaveLength(1);
    expect(lastBackupAt(db)).toBeUndefined();
    calls[0]?.end({ ok: true });
    await first;
    expect(lastBackupAt(db)).toBe(START);
    // Done, so the next one comes when it is due
    clock.now = START + 24 * HOUR;
    const second = looks[0]?.();
    expect(calls).toHaveLength(2);
    calls[1]?.end({ ok: false, error: "damaged-copy" });
    await second;
    expect(lastBackupAt(db)).toBe(START);
  });

  it("clears away what a backup cut off by a stop left, and nothing else", async () => {
    const { deps, settings, files } = setup();
    const dir = settings.dir ?? "";
    mkdirSync(dir);
    const kept = [
      "kennwort-2026-11-23.db.partial-0123456789ab",
      "kennwort-20261101T030000Z.db.partial-abc",
      "notes.txt.partial-0123456789ab",
      "notes.txt.partial-0123456789ab-journal",
      "kennwort-20261101T030000Z.db.partial-0123456789ab-other",
    ];
    const cutOff = "kennwort-20261101T030000Z.db.partial-0123456789ab";
    // SQLite's journal lies beside a copy it was still writing
    for (const name of [...kept, cutOff, `${cutOff}-journal`])
      writeFileSync(join(dir, name), "half");
    await runBackupCycle(deps);
    expect(files()).toEqual([...kept, backupName(START)].sort());
  });
});

describe("pruneBackups", () => {
  it("deletes only regular files with a backup's exact name, the oldest first", () => {
    const { settings, database, root } = setup();
    const dir = settings.dir ?? "";
    const names = [1, 2, 3, 4].map((day) => backupName(Date.parse(`2026-12-0${day}T03:00:00Z`)));
    for (const name of names) expect(backupDatabase(database, join(dir, name)).ok).toBe(true);
    const outside = join(root, "outside.db");
    writeFileSync(outside, "not ours");
    // Things that look alike or point elsewhere: none of them is a backup this server wrote
    writeFileSync(join(dir, "kennwort-2026-11-01.db"), "by hand");
    writeFileSync(join(dir, "kennwort-20261101T030000Z.db.partial-abc"), "half");
    writeFileSync(join(dir, "notes.txt"), "keep");
    mkdirSync(join(dir, "kennwort-20260101T030000Z.db"));
    symlinkSync(outside, join(dir, "kennwort-20260102T030000Z.db"));

    expect(pruneBackups(dir, 2, names[3] ?? "")).toEqual([names[1], names[0]]);
    expect(readdirSync(dir).sort()).toEqual(
      [
        "kennwort-20260101T030000Z.db",
        "kennwort-20260102T030000Z.db",
        "kennwort-20261101T030000Z.db.partial-abc",
        "kennwort-2026-11-01.db",
        names[2],
        names[3],
        "notes.txt",
      ].sort(),
    );
    expect(existsSync(outside)).toBe(true);
  });
});

describe("the notice about backups (#188)", () => {
  it("tells owners and admins of every company once when a backup fails, and nobody else", async () => {
    const { deps, settings, told, lines, clock } = setup();
    writeFileSync(settings.dir ?? "", "a file where the directory should be");
    await runBackupCycle(deps);
    expect(told()).toEqual(["backup-failed:schmidt:sandra", "backup-failed:weber:anna,jonas"]);
    expect(lines).toContainEqual({ level: "error", message: "automatic backup failed" });
    // The same trouble is told once, and the next try waits an hour instead of a minute
    for (const minutes of [1, 30, 59]) {
      clock.now = START + minutes * 60_000;
      await runBackupCycle(deps);
    }
    expect(told()).toHaveLength(2);
    expect(lines.filter((line) => line.level === "error")).toHaveLength(1);
    clock.now = START + HOUR;
    await runBackupCycle(deps);
    expect(lines.filter((line) => line.level === "error")).toHaveLength(2);
    expect(told()).toHaveLength(2);
  });

  it("tells the first owner of a trouble that began before any company was set up", async () => {
    // A fresh server: the directory is wrong from the first start, the owner joins minutes later
    const failing = setup();
    failing.db.$client.exec("DELETE FROM accounts; DELETE FROM companies");
    writeFileSync(failing.settings.dir ?? "", "a file where the directory should be");
    await runBackupCycle(failing.deps);
    expect(failing.told()).toEqual([]);
    failing.db.$client.exec(
      `INSERT INTO companies (id, created_at) VALUES ('weber', 1);
       INSERT INTO accounts (id, company_id, role, created_at, left_at) VALUES
         ('jonas', 'weber', 'owner', 1, NULL), ('max', 'weber', 'member', 1, NULL)`,
    );
    for (const hours of [1, 2, 3]) {
      failing.clock.now = START + hours * HOUR;
      await runBackupCycle(failing.deps);
    }
    expect(failing.told()).toEqual(["backup-failed:weber:jonas"]);

    const old = setup({ dir: undefined });
    old.db.$client.exec("DELETE FROM accounts; DELETE FROM companies");
    old.clock.now = START + 73 * HOUR;
    await runBackupCycle(old.deps);
    old.db.$client.exec(
      `INSERT INTO companies (id, created_at) VALUES ('schmidt', 1);
       INSERT INTO accounts (id, company_id, role, created_at, left_at) VALUES
         ('sandra', 'schmidt', 'owner', 1, NULL)`,
    );
    for (const minutes of [1, 2, 3]) {
      old.clock.now += minutes * TICK_MS;
      await runBackupCycle(old.deps);
    }
    expect(old.told()).toEqual(["backup-old:schmidt:sandra"]);
  });

  it("tells again only after a backup worked in between", async () => {
    const { deps, settings, told, clock, root, files } = setup();
    const dir = settings.dir ?? "";
    writeFileSync(join(root, "a-file"), "");
    // Below a file no directory can be made: every backup there fails
    settings.dir = join(root, "a-file", "backups");
    await runBackupCycle(deps);
    expect(told()).toHaveLength(2);
    settings.dir = dir;
    clock.now = START + HOUR;
    await runBackupCycle(deps);
    expect(files()).toHaveLength(1);
    expect(told()).toHaveLength(2);
    settings.dir = join(root, "a-file", "backups");
    clock.now = START + 26 * HOUR;
    await runBackupCycle(deps);
    expect(told()).toHaveLength(4);
  });

  it("keeps the note of a past failure out of the next backup, so a restore of it starts clean", async () => {
    const { deps, settings, clock, root, files } = setup();
    const dir = settings.dir ?? "";
    writeFileSync(join(root, "a-file"), "");
    settings.dir = join(root, "a-file", "backups");
    await runBackupCycle(deps);
    settings.dir = dir;
    clock.now = START + HOUR;
    await runBackupCycle(deps);
    const copy = openDatabase(join(dir, files()[0] ?? ""));
    expect(
      copy.$client.query("SELECT name FROM server_keys WHERE name = 'backup-trouble'").all(),
    ).toEqual([]);
    copy.$client.close();
  });

  it("writes its note about an old backup once, not at every look", async () => {
    const { deps, database, db, clock } = setup({ dir: undefined });
    expect(recordBackup(database, START - 100 * HOUR)).toBe(true);
    const noted = () =>
      db.$client
        .query("SELECT created_at AS at FROM server_keys WHERE name = 'backup-trouble'")
        .get();
    await runBackupCycle(deps);
    expect(noted()).toEqual({ at: START });
    clock.now = START + 5 * TICK_MS;
    await runBackupCycle(deps);
    expect(noted()).toEqual({ at: START });
  });

  it("says why when old backups cannot be cleared away, and still counts the backup as made", async () => {
    const { deps, lines, db, files } = setup();
    const failing = {
      ...deps,
      prune: () => {
        throw new Error("EACCES: permission denied");
      },
    };
    await runBackupCycle(failing);
    expect(files()).toHaveLength(1);
    expect(lastBackupAt(db)).toBe(START);
    expect(lines.map((line) => line.message)).toEqual([
      "old backups not deleted",
      "automatic backup written",
    ]);
  });

  it("names in the log the file it wrote, though the clock moves on while it writes", async () => {
    const { deps, files, clock } = setup();
    const logged: (string | number | boolean | undefined)[] = [];
    await runBackupCycle({
      ...deps,
      // Every look at the clock is a second later
      now: () => (clock.now += 1000),
      log: (_level, _message, fields) => void logged.push(fields?.file),
    });
    expect(logged).toEqual(files());
  });

  it("tells owners and admins once when the last backup is older than the limit", async () => {
    const { deps, database, told, clock } = setup({ dir: undefined });
    expect(recordBackup(database, START - 71 * HOUR)).toBe(true);
    await runBackupCycle(deps);
    expect(told()).toEqual([]);
    clock.now = START + HOUR + 1;
    await runBackupCycle(deps);
    expect(told()).toEqual(["backup-old:schmidt:sandra", "backup-old:weber:anna,jonas"]);
    clock.now = START + 100 * HOUR;
    await runBackupCycle(deps);
    expect(told()).toHaveLength(2);
    // A new backup ends it; the next time it grows old is a new notice
    expect(recordBackup(database, clock.now)).toBe(true);
    await runBackupCycle(deps);
    clock.now += 73 * HOUR;
    await runBackupCycle(deps);
    expect(told()).toHaveLength(4);
  });

  it("counts from the server's start while no backup was ever made", async () => {
    const { deps, told, clock } = setup({ dir: undefined });
    clock.now = START + 72 * HOUR;
    await runBackupCycle(deps);
    expect(told()).toEqual([]);
    clock.now += 1;
    await runBackupCycle(deps);
    expect(told()).toHaveLength(2);
  });

  it("says nothing about age without a limit, and nothing at all while backups work", async () => {
    const quiet = setup({ dir: undefined, maxAgeMs: undefined });
    quiet.clock.now = START + 1000 * HOUR;
    await runBackupCycle(quiet.deps);
    expect(quiet.events).toEqual([]);
    const working = setup();
    startBackups(working.deps, working.timers);
    await working.advance(10 * 24 * HOUR);
    expect(working.events).toEqual([]);
  });

  it("goes on after a cycle that throws, and never takes the server down", async () => {
    const { deps, timers, advance, db, files } = setup();
    startBackups({ ...deps, now: () => Number.NaN }, timers);
    await advance(2 * TICK_MS);
    db.$client.close();
    startBackups(deps, timers);
    await advance(2 * TICK_MS);
    expect(files().length).toBeLessThanOrEqual(1);
  });
});
