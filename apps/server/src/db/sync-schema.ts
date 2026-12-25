// The tables of the sync (K-204, docs/sicherheitsdesign.md P-21): vaults and every version of every
// entry as the client sealed and signed it. Nothing here can be read without the vault key.
import { blob, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { companies } from "./schema.ts";

/** A vault belongs to one company; who is a member is in its signed log, checked by the client */
export const vaults = sqliteTable(
  "vaults",
  {
    id: text("id").primaryKey(),
    companyId: text("company_id")
      .notNull()
      .references(() => companies.id),
    createdAt: integer("created_at").notNull(),
    /** Who created it: only this account writes the genesis of its log (review of the sync) */
    createdBy: text("created_by"),
    /** The name sealed with the vault key of nameEpoch (P-05); only members read it */
    name: blob("name", { mode: "buffer" }),
    nameEpoch: integer("name_epoch"),
    /**
     * When a manager's signed entry deleted the vault (issue #177): its ciphertexts are gone, the
     * log stays as the proof its former members check
     */
    deletedAt: integer("deleted_at"),
  },
  (table) => [index("vaults_company").on(table.companyId)],
);

const bytes = (name: string) => blob(name, { mode: "buffer" }).notNull();

/** One version of an entry: sealed entry key, sealed content and the author's signature (F-01, P-09) */
export const entryRecords = sqliteTable(
  "entry_records",
  {
    vaultId: text("vault_id")
      .notNull()
      .references(() => vaults.id),
    entryId: text("entry_id").notNull(),
    version: integer("version").notNull(),
    epoch: integer("epoch").notNull(),
    entryKey: bytes("entry_key"),
    content: bytes("content"),
    author: text("author").notNull(),
    lastSeen: bytes("last_seen"),
    signature: bytes("signature"),
    storedAt: integer("stored_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.vaultId, table.entryId, table.version] })],
);

/**
 * The membership log of a vault (P-06), entry by entry as the signer made it; the hash links the
 * next entry. The server keeps the chain whole, the clients check it (verifyLog)
 */
export const vaultLog = sqliteTable(
  "vault_log",
  {
    vaultId: text("vault_id")
      .notNull()
      .references(() => vaults.id),
    seq: integer("seq").notNull(),
    entry: text("entry").notNull(),
    hash: bytes("hash"),
    storedAt: integer("stored_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.vaultId, table.seq] })],
);

/** A vault key of one epoch wrapped to one member (P-05, F-02); only that member can open it */
export const vaultKeys = sqliteTable(
  "vault_keys",
  {
    vaultId: text("vault_id")
      .notNull()
      .references(() => vaults.id),
    accountId: text("account_id").notNull(),
    epoch: integer("epoch").notNull(),
    wrapped: bytes("wrapped"),
  },
  (table) => [primaryKey({ columns: [table.vaultId, table.accountId, table.epoch] })],
);

/**
 * A company member asks for access to a vault (K-305, P-05 step 4): the server only keeps the
 * request; access comes when a manager's client adds the member to the signed log
 */
export const vaultRequests = sqliteTable(
  "vault_requests",
  {
    vaultId: text("vault_id")
      .notNull()
      .references(() => vaults.id),
    accountId: text("account_id").notNull(),
    requestedAt: integer("requested_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.vaultId, table.accountId] })],
);

/**
 * A file attached to an entry (#195, P-29), as far as the server knows it: its padded length and
 * its times. Announced and uploaded first (`claimed_at` empty), claimed by the version of the
 * entry that names it, released by the one that no longer does. The entry itself never tells the
 * server which files it names, so its writer says it beside the record
 */
export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    vaultId: text("vault_id")
      .notNull()
      .references(() => vaults.id),
    entryId: text("entry_id").notNull(),
    /** The padded length (F-16); number and size of the chunks follow from it */
    length: integer("length").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    claimedAt: integer("claimed_at"),
    releasedAt: integer("released_at"),
  },
  (table) => [index("attachments_entry").on(table.vaultId, table.entryId)],
);

/** The sealed chunks of an attached file, one row each, so none is ever read for another */
export const attachmentChunks = sqliteTable(
  "attachment_chunks",
  {
    attachmentId: text("attachment_id")
      .notNull()
      .references(() => attachments.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    data: bytes("data"),
  },
  (table) => [primaryKey({ columns: [table.attachmentId, table.idx] })],
);

/**
 * A single entry shared with a colleague outside its vault (K-305 part 6, P-10): the share as the
 * sharer signed it, with the entry key wrapped to the recipient; one per entry and recipient
 */
export const entryShares = sqliteTable(
  "entry_shares",
  {
    vaultId: text("vault_id")
      .notNull()
      .references(() => vaults.id),
    entryId: text("entry_id").notNull(),
    recipient: text("recipient").notNull(),
    role: text("role", { enum: ["read"] }).notNull(),
    validUntil: integer("valid_until").notNull(),
    commitment: bytes("commitment"),
    wrappedKey: bytes("wrapped_key"),
    sharer: text("sharer").notNull(),
    time: integer("time").notNull(),
    signature: bytes("signature"),
    storedAt: integer("stored_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.vaultId, table.entryId, table.recipient] }),
    index("entry_shares_recipient").on(table.recipient),
  ],
);
