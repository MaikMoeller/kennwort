import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrate, openDatabase } from "../db/database.ts";
import type { NotifyEvent } from "../notifications/notify.ts";
import { backupName, runBackupCycle } from "./auto-backup.ts";
import { backupDatabase } from "./backup.ts";
import { lastBackupAt, recordBackup } from "./last-backup.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const START = Date.parse("2026-12-11T03:00:00Z");
/** What a server clock showed that ran two months ahead until somebody set it right */
const AHEAD = START + 60 * DAY;

const setup = (makesBackups = true) => {
  const root = mkdtempSync(join(tmpdir(), "kennwort-clock-"));
  const database = join(root, "kennwort.db");
  const dir = join(root, "backups");
  const db = openDatabase(database);
  migrate(db);
  db.$client.exec(
    `INSERT INTO companies (id, created_at) VALUES ('weber', 1);
     INSERT INTO accounts (id, company_id, role, created_at) VALUES ('jonas', 'weber', 'owner', 1)`,
  );
  const events: string[] = [];
  const deps = {
    db,
    database,
    settings: {
      dir: makesBackups ? dir : undefined,
      intervalMs: DAY,
      keep: 3,
      maxAgeMs: 3 * DAY,
    },
    backup: backupDatabase,
    notify: (event: NotifyEvent) => void events.push(event.kind),
    startedAt: START,
    log: () => undefined,
  };
  const lookAt = (at: number) => runBackupCycle({ ...deps, now: () => at });
  const files = () => (existsSync(dir) ? readdirSync(dir).sort() : []);
  return { db, database, dir, events, lookAt, files };
};

describe("automatic backups after a server clock that ran ahead (#323)", () => {
  it("go on at once when the clock is right again, one per interval", async () => {
    const { db, lookAt, files } = setup();
    await lookAt(AHEAD);
    await lookAt(START);
    expect(files()).toEqual([backupName(START), backupName(AHEAD)]);
    expect(lastBackupAt(db)).toBe(START);
    await lookAt(START + HOUR);
    expect(files()).toHaveLength(2);
    await lookAt(START + DAY);
    expect(files()).toContain(backupName(START + DAY));
  });

  it("push out the backups dated ahead first: those are older than they say", async () => {
    const { lookAt, files } = setup();
    for (const day of [0, 1, 2]) await lookAt(AHEAD + day * DAY);
    await lookAt(START);
    expect(files()).toEqual([START, AHEAD + DAY, AHEAD + 2 * DAY].map(backupName));
    for (const day of [1, 2, 3]) await lookAt(START + day * DAY);
    expect(files()).toEqual([1, 2, 3].map((day) => backupName(START + day * DAY)));
  });

  it("try again after a failure noted while the clock was ahead", async () => {
    const { dir, lookAt, files, events } = setup();
    writeFileSync(dir, "a file where the directory should be");
    await lookAt(AHEAD);
    expect(events).toEqual(["backup-failed"]);
    rmSync(dir);
    mkdirSync(dir);
    await lookAt(START);
    expect(files()).toEqual([backupName(START)]);
  });

  it("tell of an old backup by hand whose time lies ahead, counted from the server's start", async () => {
    const { database, lookAt, events } = setup(false);
    expect(recordBackup(database, AHEAD)).toBe(true);
    await lookAt(START + 3 * DAY);
    expect(events).toEqual([]);
    await lookAt(START + 3 * DAY + 1);
    expect(events).toEqual(["backup-old"]);
  });
});
