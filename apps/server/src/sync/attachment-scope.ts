/**
 * The attached files of one company (#195, P-29). As in the sync scope every query goes through the
 * company's vaults: a file in a vault of another company does not exist. The server reads one chunk
 * at a time and never a whole file.
 */

import { chunkTotal } from "@kennwort/core";
import { attachmentLength } from "@kennwort/crypto";
import { and, count, eq, isNotNull, isNull, sql, sum } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { attachmentChunks, attachments, vaults } from "../db/schema.ts";
import { type Limits, OPEN_ATTACHMENTS, openAttachmentBytes } from "../limits/limits.ts";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Attachment = typeof attachments.$inferSelect;
/** The entry a file belongs to, IDs as text */
export type Entry = { vaultId: string; entryId: string };

const ofEntry = ({ vaultId, entryId }: Entry) =>
  and(eq(attachments.vaultId, vaultId), eq(attachments.entryId, entryId));

/** How many chunks of a file are there; they come in order, so also the number of the next one */
const chunksOf = (db: Db | Tx, id: string) =>
  db
    .select({ n: count() })
    .from(attachmentChunks)
    .where(eq(attachmentChunks.attachmentId, id))
    .get()?.n ?? 0;

/** What a company's files take of its storage: padded, and also those reserved or released */
export const attachmentBytes = (db: Db | Tx, companyId: string) =>
  Number(
    db
      .select({ bytes: sum(attachments.length) })
      .from(attachments)
      .innerJoin(vaults, eq(vaults.id, attachments.vaultId))
      .where(eq(vaults.companyId, companyId))
      .get()?.bytes ?? 0,
  );

type Room = Pick<Limits, "attachmentBytes" | "companyAttachmentBytes">;
type Announcement = Entry & { id: string; length: number; createdBy: string };

/** Which limit keeps the file out, if one does */
const overLimit = (tx: Tx, companyId: string, file: Announcement, limits: Room) => {
  if (file.length > attachmentLength(limits.attachmentBytes)) return "attachment-size" as const;
  const open = tx
    .select({ n: count(), bytes: sum(attachments.length) })
    .from(attachments)
    .where(and(eq(attachments.createdBy, file.createdBy), isNull(attachments.claimedAt)))
    .get();
  const reserved = Number(open?.bytes ?? 0) + file.length;
  if ((open?.n ?? 0) >= OPEN_ATTACHMENTS || reserved > openAttachmentBytes(limits))
    return "open-attachments" as const;
  // Counted when announced, not when uploaded: uploads at the same time share one room
  if (attachmentBytes(tx, companyId) + file.length > limits.companyAttachmentBytes)
    return "attachments" as const;
  return undefined;
};

export const attachmentScope = (db: Db, companyId: string) => {
  const find = (entry: Entry, id: string): Attachment | undefined =>
    db
      .select({ row: attachments })
      .from(attachments)
      .innerJoin(vaults, eq(vaults.id, attachments.vaultId))
      .where(and(eq(vaults.companyId, companyId), eq(attachments.id, id), ofEntry(entry)))
      .get()?.row;

  return {
    attachment: find,
    /**
     * Reserves room for a file about to be uploaded, for an entry of a vault of this company. The
     * same announcement again tells which chunk comes next; an ID that exists is taken
     */
    announceAttachment: (file: Announcement, at: number, limits: Room) =>
      db.transaction((tx) => {
        const known = tx.select().from(attachments).where(eq(attachments.id, file.id)).get();
        if (known) {
          const same =
            known.claimedAt === null &&
            (["vaultId", "entryId", "length", "createdBy"] as const).every(
              (key) => known[key] === file[key],
            );
          return same ? { next: chunksOf(tx, file.id) } : ("taken" as const);
        }
        const limit = overLimit(tx, companyId, file, limits);
        if (limit) return { limit };
        tx.insert(attachments)
          .values({ ...file, createdAt: at })
          .run();
        return "announced" as const;
      }),
    /**
     * Stores the chunk an open upload needs next. One that is there already stays: the same bytes
     * again are fine, after an answer that got lost, others are not
     */
    storeChunk: (id: string, index: number, chunk: Uint8Array) =>
      db.transaction((tx) => {
        const next = chunksOf(tx, id);
        if (index > next) return { error: "order" as const, next };
        if (index === next) {
          tx.insert(attachmentChunks)
            .values({ attachmentId: id, idx: index, data: Buffer.from(chunk) })
            .run();
          return { next: next + 1 };
        }
        return chunkAt(tx, id, index)?.equals(chunk) ? { next } : { error: "different" as const };
      }),
    chunk: (id: string, index: number) => chunkAt(db, id, index),
    /** Deletes an upload no version has claimed, with its chunks; false when one has */
    cancelAttachment: (id: string) =>
      db
        .delete(attachments)
        .where(and(eq(attachments.id, id), isNull(attachments.claimedAt)))
        .returning({ id: attachments.id })
        .get() !== undefined,
  };
};

const chunkAt = (db: Db | Tx, id: string, index: number) =>
  db
    .select({ data: attachmentChunks.data })
    .from(attachmentChunks)
    .where(and(eq(attachmentChunks.attachmentId, id), eq(attachmentChunks.idx, index)))
    .get()?.data;

/** Which of these files the entry has whole, whether claimed or not */
const wholeOf = (tx: Tx, entry: Entry) =>
  new Set(
    tx
      .select({
        id: attachments.id,
        length: attachments.length,
        chunks: count(attachmentChunks.idx),
      })
      .from(attachments)
      .innerJoin(attachmentChunks, eq(attachmentChunks.attachmentId, attachments.id))
      .where(ofEntry(entry))
      .groupBy(attachments.id)
      .all()
      .filter((file) => file.chunks === chunkTotal(file.length))
      .map((file) => file.id),
  );

/**
 * What a version means for its entry's files, in the transaction that stores it: those it names are
 * claimed, or taken back if they were released; those it no longer names are released, and go once
 * their time is over (attachment-sweep.ts), since an earlier version still names them; a tombstone
 * drops them all. Gives the files it names that are not there whole, and none for a tombstone that
 * does not speak of files the entry has: then nothing changed, and the version must not be stored,
 * or an entry would name a file nobody has. `named` is undefined for a client from before files:
 * its version may be an earlier one brought back, which names a removed file again, and nobody can
 * tell. So every released file is taken back; it goes once a client that knows files leaves it out.
 */
export const settleAttachments = (
  tx: Tx,
  entry: Entry,
  { named, gone, at }: { named: readonly string[] | undefined; gone: boolean; at: number },
): string[] | undefined => {
  const claimed = and(
    ofEntry(entry),
    isNotNull(attachments.claimedAt),
    isNull(attachments.releasedAt),
  );
  if (gone) {
    if (!named && tx.select().from(attachments).where(claimed).get()) return [];
    tx.delete(attachments).where(ofEntry(entry)).run();
    return undefined;
  }
  if (!named) {
    tx.update(attachments)
      .set({ releasedAt: null })
      .where(and(ofEntry(entry), isNotNull(attachments.releasedAt)))
      .run();
    return undefined;
  }
  const ids = [...new Set(named)];
  const whole = ids.length > 0 ? wholeOf(tx, entry) : new Set<string>();
  const missing = ids.filter((id) => !whole.has(id));
  if (missing.length > 0) return missing;
  // In JSON, one parameter however many files there are
  const isNamed = sql`${attachments.id} in (select value from json_each(${JSON.stringify(ids)}))`;
  tx.update(attachments)
    .set({ releasedAt: at })
    .where(and(claimed, sql`not ${isNamed}`))
    .run();
  tx.update(attachments)
    .set({ claimedAt: sql`coalesce(${attachments.claimedAt}, ${at})`, releasedAt: null })
    .where(and(ofEntry(entry), isNamed))
    .run();
  return undefined;
};

/** Drops the uploads an account has not finished with: it has left, and nobody else claims them */
export const dropOpenAttachments = (tx: Tx, accountId: string) =>
  tx
    .delete(attachments)
    .where(and(eq(attachments.createdBy, accountId), isNull(attachments.claimedAt)))
    .run();
