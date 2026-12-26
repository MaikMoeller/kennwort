/**
 * The vaults and entry records of one company (K-204). Like the company scope, every query filters
 * by the session's company: a vault of another company does not exist for these functions.
 */
import { EntryRecord, encodeBytes, isTombstone } from "@kennwort/core";
import { and, asc, count, eq, inArray, lt, max, sql } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { entryRecords, entryShares, vaults } from "../db/schema.ts";
import type { Limits } from "../limits/limits.ts";
import { settleAttachments } from "./attachment-scope.ts";

type Row = typeof entryRecords.$inferSelect;

const toRow = (record: EntryRecord, storedAt: number): Row => ({
  vaultId: encodeBytes(record.vaultId),
  entryId: encodeBytes(record.entryId),
  version: record.version,
  epoch: record.epoch,
  entryKey: Buffer.from(record.entryKey),
  content: Buffer.from(record.content),
  author: encodeBytes(record.author),
  lastSeen: Buffer.from(record.lastSeen),
  signature: Buffer.from(record.signature),
  storedAt,
});

/** A stored row back as the record the client signed; the schema checks it once more */
const toRecord = (row: Row): EntryRecord =>
  EntryRecord.parse({
    vaultId: row.vaultId,
    entryId: row.entryId,
    version: row.version,
    epoch: row.epoch,
    entryKey: encodeBytes(row.entryKey),
    content: encodeBytes(row.content),
    author: row.author,
    lastSeen: encodeBytes(row.lastSeen),
    signature: encodeBytes(row.signature),
  });

export type Appended =
  | { stored: true; bytes: number }
  | {
      stored: false;
      current: EntryRecord | undefined;
      epoch?: true;
      deleted?: true;
      /** The files it names that the entry does not have whole (settleAttachments) */
      missing?: string[];
    }
  | { stored: false; limit: "versions" | "storage" };

/** What a record takes of its company's storage (#181): its ciphertexts and the signature */
const bytesOf = (record: EntryRecord) =>
  record.entryKey.length + record.content.length + record.lastSeen.length + record.signature.length;

const recordBytesSql = sql<number>`coalesce(sum(length(${entryRecords.entryKey}) + length(${entryRecords.content}) + length(${entryRecords.lastSeen}) + length(${entryRecords.signature})), 0)`;

/** The bytes of all entry records of a company, as bytesOf counts each; a scan, so asked rarely */
export const storedBytes = (db: Db, companyId: string) =>
  db
    .select({ bytes: recordBytesSql })
    .from(entryRecords)
    .where(
      inArray(
        entryRecords.vaultId,
        db.select({ id: vaults.id }).from(vaults).where(eq(vaults.companyId, companyId)),
      ),
    )
    .get()?.bytes ?? 0;

/**
 * A new vault; an ID that exists anywhere on the server is taken. None beyond the limits of the
 * company and of the account that asks (#181)
 */
const vaultCreation = (db: Db, companyId: string) => {
  const vaultCount = (createdBy?: string) =>
    db
      .select({ n: count() })
      .from(vaults)
      .where(
        and(
          eq(vaults.companyId, companyId),
          createdBy ? eq(vaults.createdBy, createdBy) : undefined,
        ),
      )
      .get()?.n ?? 0;
  return (
    vaultId: string,
    createdAt: number,
    createdBy: string,
    limits: Pick<Limits, "companyVaults" | "accountVaults">,
  ) => {
    if (db.select().from(vaults).where(eq(vaults.id, vaultId)).get()) return "taken" as const;
    if (vaultCount() >= limits.companyVaults) return "vaults" as const;
    if (vaultCount(createdBy) >= limits.accountVaults) return "account-vaults" as const;
    db.insert(vaults).values({ id: vaultId, companyId, createdAt, createdBy }).run();
    return "created" as const;
  };
};

const recordAppender = (
  db: Db,
  vault: (vaultId: string) => typeof vaults.$inferSelect | undefined,
  latestOf: (vaultId: string, entryId: string) => EntryRecord | undefined,
) => {
  return (
    record: EntryRecord,
    storedAt: number,
    epoch: number,
    room: { versions: number; bytes: number; rewriteBytes: number },
    named?: readonly string[],
  ): Appended | undefined => {
    const vaultId = encodeBytes(record.vaultId);
    // A deleted vault keeps no ciphertext, whenever the upload began (issue #177): the route
    // checked the writer's role before it read the body
    const row = vault(vaultId);
    if (!row || row.deletedAt != null) return undefined;
    return db.transaction((tx): Appended => {
      const entryId = encodeBytes(record.entryId);
      const current = latestOf(vaultId, entryId);
      if (record.epoch !== epoch) return { stored: false, current, epoch: true as const };
      if ((current?.version ?? 0) + 1 !== record.version) return { stored: false, current };
      const gone = isTombstone(record);
      if (current && isTombstone(current) && !gone)
        return { stored: false, current, deleted: true as const };
      // An entry's first version in a newer epoch is its rewrite after a key change (P-11):
      // the limits do not keep it out, or the entry stays readable with a key someone who left
      // holds. Once per entry and epoch; a manager starts as many epochs as they like, so the
      // bytes have a ceiling of their own, and with them the versions. Deleting a living entry
      // drops its earlier versions and frees space, so limits never block permanent deletion.
      const rewrite = current !== undefined && current.epoch < record.epoch;
      const deleting = gone && current !== undefined && !isTombstone(current);
      const bytes = bytesOf(record);
      if (!rewrite && !deleting && record.version > room.versions)
        return { stored: false, limit: "versions" };
      const earlier = and(
        eq(entryRecords.vaultId, vaultId),
        eq(entryRecords.entryId, entryId),
        lt(entryRecords.version, record.version),
      );
      const dropped = gone
        ? (tx.select({ bytes: recordBytesSql }).from(entryRecords).where(earlier).get()?.bytes ?? 0)
        : 0;
      // A tombstone only skips the storage limit while it frees space (or stays neutral); a
      // bloated lastSeen field cannot bypass the limit
      const net = deleting ? bytes - dropped : bytes;
      if (net > 0 && net > (rewrite ? room.rewriteBytes : room.bytes))
        return { stored: false, limit: "storage" };
      const missing = settleAttachments(tx, { vaultId, entryId }, { named, gone, at: storedAt });
      if (missing) return { stored: false, current, missing };
      tx.insert(entryRecords).values(toRow(record, storedAt)).run();
      if (!gone) return { stored: true, bytes };
      tx.delete(entryRecords).where(earlier).run();
      tx.delete(entryShares)
        .where(and(eq(entryShares.vaultId, vaultId), eq(entryShares.entryId, entryId)))
        .run();
      return { stored: true, bytes: bytes - dropped };
    });
  };
};

export const syncScope = (db: Db, companyId: string) => {
  const vault = (vaultId: string) =>
    db
      .select()
      .from(vaults)
      .where(and(eq(vaults.companyId, companyId), eq(vaults.id, vaultId)))
      .get();

  const latestOf = (vaultId: string, entryId: string) => {
    const row = db
      .select()
      .from(entryRecords)
      .where(and(eq(entryRecords.vaultId, vaultId), eq(entryRecords.entryId, entryId)))
      .orderBy(sql`${entryRecords.version} desc`)
      .limit(1)
      .get();
    return row && toRecord(row);
  };

  /** The stored rows of one entry of a vault of the company, oldest version first */
  const rowsOf = (vaultId: string, entryId: string) =>
    db
      .select()
      .from(entryRecords)
      .where(and(eq(entryRecords.vaultId, vaultId), eq(entryRecords.entryId, entryId)))
      .orderBy(asc(entryRecords.version))
      .all();

  return {
    vault,
    createVault: vaultCreation(db, companyId),
    /** The newest version of every entry in the vault, or undefined for a vault not in the company */
    latest: (vaultId: string) => {
      if (!vault(vaultId)) return undefined;
      const newest = db
        .select({
          entryId: entryRecords.entryId,
          version: max(entryRecords.version).as("newest_version"),
        })
        .from(entryRecords)
        .where(eq(entryRecords.vaultId, vaultId))
        .groupBy(entryRecords.entryId)
        .as("newest");
      return db
        .select({ row: entryRecords })
        .from(entryRecords)
        .innerJoin(
          newest,
          and(eq(entryRecords.entryId, newest.entryId), eq(entryRecords.version, newest.version)),
        )
        .where(eq(entryRecords.vaultId, vaultId))
        .orderBy(asc(entryRecords.entryId))
        .all()
        .map(({ row }) => toRecord(row));
    },
    /** How long ago the newest version of every entry came, by this server's clock, in seconds */
    ages: (vaultId: string, now: number) =>
      db
        .select({
          entryId: entryRecords.entryId,
          // Never null: every group has a row
          version: max(entryRecords.version).mapWith(Number),
          // SQLite takes a bare column of the row that has the maximum
          storedAt: entryRecords.storedAt,
        })
        .from(entryRecords)
        .where(eq(entryRecords.vaultId, vaultId))
        .groupBy(entryRecords.entryId)
        .all()
        .map(({ entryId, version, storedAt }) => ({
          entryId,
          version,
          seconds: Math.floor((now - storedAt) / 1000),
        })),
    /** The newest version of one entry */
    newest: (vaultId: string, entryId: string) =>
      vault(vaultId) ? latestOf(vaultId, entryId) : undefined,
    /** Every version of one entry, oldest first */
    versions: (vaultId: string, entryId: string) =>
      vault(vaultId) ? rowsOf(vaultId, entryId).map(toRecord) : undefined,
    /**
     * The same with the time at which this server stored each version (Unix milliseconds, its own
     * clock), for the history an entry shows (#194). Nothing signs that time, so a client shows it
     * as the server's word and never decides anything by it.
     */
    history: (vaultId: string, entryId: string) =>
      vault(vaultId)
        ? rowsOf(vaultId, entryId).map((row) => ({ record: toRecord(row), storedAt: row.storedAt }))
        : undefined,
    /**
     * Stores a record only as the next version of its entry (P-21) and only in the vault's current
     * epoch (P-11); else names the current one. A tombstone ends the entry (P-09): the versions
     * before it and the entry's shares are dropped, and only another tombstone follows one. `room`
     * is what the limits leave (#181): the most versions of an entry, and the bytes the company
     * may still store. The rewrite after a key change is taken beyond both, up to `rewriteBytes`.
     * `named` are the entry's files as the version names them (attachment-scope.ts)
     */
    append: recordAppender(db, vault, latestOf),
  };
};

export type SyncScope = ReturnType<typeof syncScope>;
