/**
 * Puts a backup in place of the database (K-703), only while no server has it open: a running
 * server would keep writing into the file it opened and lose every write after the restore. The
 * check asks SQLite to leave WAL mode, which it refuses while any other connection is open
 * (https://sqlite.org/pragma.html#pragma_journal_mode); the server goes back to WAL when it starts.
 * The backup must be whole and must come from this version or an older one: a schema this server
 * does not know it cannot migrate. The database it replaces is kept beside it, never deleted.
 */
import { Database } from "bun:sqlite";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname } from "node:path";
import { migrationHash } from "../db/database.ts";
import type { EmbeddedMigration } from "../db/embed.ts";
import { migrations } from "../db/migrations.gen.ts";
import { isIntact } from "./backup.ts";
import { err, ok } from "./result.ts";

export type RestoreError =
  | "no-backup"
  | "damaged-backup"
  | "not-kennwort"
  | "newer-schema"
  | "in-use";

/** The migrations a database went through; undefined when it is no Kennwort database */
const appliedHashes = (path: string) => {
  const db = new Database(path, { readonly: true });
  try {
    const rows = db.query("SELECT hash FROM __drizzle_migrations").all() as { hash: string }[];
    return rows.map((row) => row.hash);
  } catch {
    return undefined;
  } finally {
    db.close();
  }
};

/** False while another connection, such as a running server, has the database open */
const notInUse = (path: string) => {
  try {
    const db = new Database(path);
    try {
      db.query("PRAGMA journal_mode = DELETE").get();
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
};

/**
 * Whether a file is a backup this server can restore: there, whole, a Kennwort database and not
 * from a newer version; gives the number of migrations it went through. `verify` asks the same.
 */
export const checkBackup = (backup: string, list: readonly EmbeddedMigration[] = migrations) => {
  if (!existsSync(backup)) return err<RestoreError>("no-backup");
  if (!isIntact(backup)) return err<RestoreError>("damaged-backup");
  const applied = appliedHashes(backup);
  if (!applied || applied.length === 0) return err<RestoreError>("not-kennwort");
  const known = new Set(list.map(migrationHash));
  if (!applied.every((hash) => known.has(hash))) return err<RestoreError>("newer-schema");
  return ok(applied.length);
};

const randomSuffix = () => Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString("hex");

const PIECE_BYTES = 1024 * 1024;

/** What decides the order on the disk */
export type Disk = {
  sync: (fd: number) => void;
  rename: (from: string, to: string) => void;
};
const realDisk: Disk = { sync: fsyncSync, rename: renameSync };

/** Writes all of the piece; false for an empty one, the end of the file */
const writePiece = (fd: number, piece: Uint8Array) => {
  // On a descriptor writeFileSync goes on until everything is written, writeSync may stop short
  writeFileSync(fd, piece);
  return piece.length > 0;
};

/**
 * Creates the file anew, readable by the owner alone from the first byte: "wx" fails on anything
 * already there, a planted link included, so nothing is written through it (review of K-703)
 */
const copyExclusive = (from: string, to: string, disk: Disk) => {
  const target = openSync(to, "wx", 0o600);
  try {
    const source = openSync(from, "r");
    try {
      // Piece by piece: with attached files (#195) a backup is larger than the memory
      const piece = new Uint8Array(PIECE_BYTES);
      while (writePiece(target, piece.subarray(0, readSync(source, piece)))) {}
      // On the disk before it takes the database's name: after a power cut the name could else
      // stand for an empty file, and a server would start with that
      disk.sync(target);
    } finally {
      closeSync(source);
    }
  } finally {
    closeSync(target);
  }
};

/** Puts the names in a directory on the disk; syncing a file does not do that for its name */
const syncNames = (directory: string, disk: Disk) => {
  const fd = openSync(directory, "r");
  try {
    disk.sync(fd);
  } finally {
    closeSync(fd);
  }
};

const REPLACED = ".replaced-";
const RESTORING = ".restoring-";

/**
 * What a restore left that was cut off, as by a kill or a power cut, before the backup was in
 * place: the database is missing, and beside it lies the one it replaced or an unfinished copy. A
 * server that started then would make an empty database and look like a new one (#323). Gives the
 * replaced database to go back to, the newest; undefined when nothing was cut off.
 */
export const interruptedRestore = (database: string) => {
  if (existsSync(database) || !existsSync(dirname(database))) return undefined;
  const after = (infix: string, rest: RegExp) => {
    const prefix = basename(database) + infix;
    return readdirSync(dirname(database))
      .filter((name) => name.startsWith(prefix) && rest.test(name.slice(prefix.length)))
      .map((name) => name.slice(prefix.length));
  };
  const newest = after(REPLACED, /^\d+$/).sort((a, b) => Number(b) - Number(a))[0];
  if (newest === undefined && after(RESTORING, /^[0-9a-f]{12}$/).length === 0) return undefined;
  return { replaced: newest && `${database}${REPLACED}${newest}` };
};

export type RestoreDeps = {
  now: () => number;
  /** The migrations this server knows; only tests pass others */
  migrations?: readonly EmbeddedMigration[];
  /** Only tests pass another, to see the order */
  disk?: Disk;
};

export const restoreDatabase = (backup: string, database: string, deps: RestoreDeps) => {
  const disk = deps.disk ?? realDisk;
  const checked = checkBackup(backup, deps.migrations ?? migrations);
  if (!checked.ok) return checked;
  if (existsSync(database) && !notInUse(database)) return err<RestoreError>("in-use");
  mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
  const incoming = `${database}${RESTORING}${randomSuffix()}`;
  copyExclusive(backup, incoming, disk);
  // First the copy's name, so that interruptedRestore finds a trace of whatever comes after
  syncNames(dirname(database), disk);
  const replaced = existsSync(database) ? `${database}${REPLACED}${deps.now()}` : undefined;
  if (replaced) disk.rename(database, replaced);
  // Left over only from a server that did not shut down cleanly; they belong to the old file
  for (const suffix of ["-wal", "-shm"]) rmSync(`${database}${suffix}`, { force: true });
  disk.rename(incoming, database);
  syncNames(dirname(database), disk);
  return ok({ replaced, migrations: checked.value });
};
