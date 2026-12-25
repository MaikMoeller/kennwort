/**
 * Backups the server makes itself (#188): with KENNWORT_BACKUP_DIR set it writes one every
 * interval into that directory, the same checked copy as `backup` (backup.ts: `VACUUM INTO`,
 * integrity_check, 0600, never over a file that is there), and keeps the newest few. No cron: a
 * small company rarely sets one up. Owners and admins of every company hear once when a backup
 * fails or the last one is older than the limit (K-602), and again only after things were fine in
 * between. The copy is made outside the server's own process (backup-process.ts): with attached
 * files (#195) it takes seconds per gigabyte, and the server answers meanwhile.
 */
import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../db/database.ts";
import type { Log } from "../log.ts";
import type { Notify } from "../notifications/notify.ts";
import { notifyOperators } from "../notifications/recipients.ts";
import { realTimers, type Timers } from "../updates/update-check.ts";
import { lastBackupAt, noteBackup } from "./last-backup.ts";

export type BackupSettings = {
  /** Where the backups go; undefined and the server makes none */
  dir: string | undefined;
  intervalMs: number;
  /** How many backups stay in the directory */
  keep: number;
  /** Past this age of the last backup owners and admins are told; undefined and nobody is */
  maxAgeMs: number | undefined;
};

export type BackupOutcome = { ok: true } | { ok: false; error: string };

export type AutoBackupDeps = {
  db: Db;
  database: string;
  settings: BackupSettings;
  /** Writes the checked copy, or says why not */
  backup: (database: string, target: string) => BackupOutcome | Promise<BackupOutcome>;
  notify: Notify;
  now: () => number;
  /** When this process started, ms: the age counts from here while no backup was ever made */
  startedAt: number;
  log: Log;
  /** Deletes the backups past the retention; only tests pass another, to let it fail */
  prune?: typeof pruneBackups;
};

/** How often the server looks whether a backup is due or the last one too old */
export const TICK_MS = 60 * 1000;
/** After a failed backup the next try waits this long, so a full disk fills no log */
export const RETRY_MS = 60 * 60 * 1000;
const TROUBLE = "backup-trouble";
type Trouble = "backup-failed" | "backup-old";

/** kennwort-20261211T030000Z.db: the moment in UTC, so the names sort by time */
export const backupName = (at: number) =>
  `kennwort-${new Date(at)
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "")}.db`;
const BACKUP_NAME = /^kennwort-\d{8}T\d{6}Z\.db$/;
/** What backup.ts writes into before the copy is checked and gets its name, and SQLite's journal */
const UNFINISHED_NAME = /^kennwort-\d{8}T\d{6}Z\.db\.partial-[0-9a-f]{12}(-journal)?$/;

const isFile = (path: string) => {
  try {
    // lstat: a link with a backup's name is not a backup, wherever it points
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
};

/**
 * Deletes all but the newest `keep` backups and gives the names it deleted. Only regular files
 * directly in the directory whose whole name is one this module writes: nothing else there, and
 * nothing outside it, is ever touched. The one just written always stays. A name later than its
 * comes from a clock that ran ahead (#323): that backup is older than it says and goes first, or
 * it would push out every new one until its date has passed.
 */
export const pruneBackups = (dir: string, keep: number, written: string) => {
  const names = readdirSync(dir)
    .filter((name) => name !== written && BACKUP_NAME.test(name) && isFile(join(dir, name)))
    .sort()
    .reverse();
  const old = [
    ...names.filter((name) => name < written),
    ...names.filter((name) => name > written),
  ].slice(keep - 1);
  for (const name of old) rmSync(join(dir, name), { force: true });
  return old;
};

/**
 * Deletes what a backup left that was cut off, as when the server stopped meanwhile: it is as large
 * as the database, and nothing else removes it. Only one backup runs at a time (startBackups).
 */
const clearUnfinished = (dir: string) => {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir))
    if (UNFINISHED_NAME.test(name) && isFile(join(dir, name)))
      rmSync(join(dir, name), { force: true });
};

/** Marks a trouble nobody could be told of yet: no company had an owner or admin then */
const UNTOLD = " untold";
type Noted = { kind: Trouble; at: number; told: boolean };

/** The trouble not yet over, the time it was last met and whether anyone was told of it */
const trouble = (db: Db): Noted | undefined => {
  const row = db.$client
    .query(`SELECT value, created_at AS at FROM server_keys WHERE name = '${TROUBLE}'`)
    .get() as { value: string; at: number } | null;
  if (!row) return undefined;
  const told = !row.value.endsWith(UNTOLD);
  const kind = (told ? row.value : row.value.slice(0, -UNTOLD.length)) as Trouble;
  return { kind, at: row.at, told };
};

const setTrouble = (db: Db, { kind, at, told }: Noted) =>
  db.$client
    .query(
      `INSERT INTO server_keys (name, value, created_at) VALUES ('${TROUBLE}', ?1, ?2)
       ON CONFLICT (name) DO UPDATE SET value = ?1, created_at = ?2`,
    )
    .run(told ? kind : kind + UNTOLD, at);

const clearTrouble = (db: Db) =>
  db.$client.query(`DELETE FROM server_keys WHERE name = '${TROUBLE}'`).run();

/**
 * Notes a trouble and tells of it once: a kind already told brings no second notification. Told
 * is it only when somebody was there to hear, so a trouble from before the first company was set
 * up reaches its owner at the next look.
 */
const report = (deps: AutoBackupDeps, kind: Trouble, before: Noted | undefined, at: number) => {
  const told =
    (before?.kind === kind && before.told) || notifyOperators(deps.db, deps.notify, kind) > 0;
  setTrouble(deps.db, { kind, at, told });
};

/** Why the backup failed; undefined when it is written */
const writeBackup = async (deps: AutoBackupDeps, dir: string, at: number) => {
  try {
    clearUnfinished(dir);
    const result = await deps.backup(deps.database, join(dir, backupName(at)));
    return result.ok ? undefined : result.error;
  } catch {
    // A directory that cannot be made or written
    return "not-writable";
  }
};

/** How many backups past the retention were deleted; the backup is made whether or not that works */
const deleteOld = (deps: AutoBackupDeps, dir: string, written: string) => {
  try {
    return (deps.prune ?? pruneBackups)(dir, deps.settings.keep, written).length;
  } catch (error) {
    deps.log("error", "old backups not deleted", { reason: (error as Error).name });
    return 0;
  }
};

/**
 * Whether less than `span` has passed since `at`. Not so for a time still to come: the clock ran
 * ahead when it was noted (#323), and waiting for it could take months.
 */
const within = (span: number, at: number, now: number) => at <= now && now - at < span;

/** Makes the backup that is due; true when one was due and failed */
const backUpWhenDue = async (deps: AutoBackupDeps) => {
  const { db, settings, log } = deps;
  const now = deps.now();
  const last = lastBackupAt(db);
  const before = trouble(db);
  const due = last === undefined || !within(settings.intervalMs, last, now);
  const waiting = before?.kind === "backup-failed" && within(RETRY_MS, before.at, now);
  if (!settings.dir || !due || waiting) return waiting;
  // Cleared before the copy is taken, so no backup carries the note of a failure before it
  if (before) clearTrouble(db);
  const failure = await writeBackup(deps, settings.dir, now);
  if (failure) {
    log("error", "automatic backup failed", { reason: failure });
    report(deps, "backup-failed", before, now);
    return true;
  }
  noteBackup(db, now);
  const deleted = deleteOld(deps, settings.dir, backupName(now));
  log("info", "automatic backup written", { file: backupName(now), deleted });
  return false;
};

/** One look: a backup when one is due, then the notice when the last one is too old */
export const runBackupCycle = async (deps: AutoBackupDeps) => {
  const failed = await backUpWhenDue(deps);
  if (failed) return;
  const { db, settings } = deps;
  const before = trouble(db);
  const now = deps.now();
  const last = lastBackupAt(db);
  // A time still to come says nothing about the age, as if no backup had been made
  const age = now - (last !== undefined && last <= now ? last : deps.startedAt);
  const old = settings.maxAgeMs !== undefined && age > settings.maxAgeMs;
  const noted = before?.kind === "backup-old" ? before : undefined;
  // Noted once, when it begins: the time matters only for the next try after a failure
  if (old && !noted?.told) report(deps, "backup-old", before, noted?.at ?? now);
  else if (!old && before) clearTrouble(db);
};

export const startBackups = (deps: AutoBackupDeps, timers: Timers = realTimers) => {
  // A backup may take longer than the time between two looks: one at a time
  const running = new Set<string>();
  const look = async () => {
    if (running.has(deps.database)) return;
    running.add(deps.database);
    try {
      await runBackupCycle(deps);
    } catch {
      // A database that is closing or a clock gone wrong: the next look tries again
      deps.log("error", "backup check failed");
    } finally {
      running.delete(deps.database);
    }
  };
  timers.every(TICK_MS, look);
};
