/**
 * Vault membership on the server (K-305, P-05, P-06): the signed log and the wrapped vault keys.
 * An entry is stored only if it is the next link of the chain, signed by the session, and passes
 * the client's own check (vault-chain.ts); log and keys go only to current members. A rotation
 * (K-307, P-11) comes with the new key for exactly the members the log names after it. A rename
 * comes with the sealed name its entry commits to; a deletion drops the vault's ciphertexts and
 * leaves the log as its proof to who was a member (issue #177).
 */
import {
  encodeBytes,
  entryHash,
  GENESIS_HASH,
  LogAppend,
  type LogEntry,
  LogEntryWire,
  type NotificationKind,
  nameCommitment,
  SeqWire,
  StaleLogWire,
  toWire,
  VaultKeysWire,
  VaultListWire,
  VaultLogWire,
} from "@kennwort/core";
import { and, asc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import type { z } from "zod";
import type { Db } from "../db/database.ts";
import {
  attachments,
  entryRecords,
  entryShares,
  vaultKeys,
  vaultLog,
  vaultRequests,
  vaults,
} from "../db/schema.ts";
import { type Notify, noNotify } from "../notifications/notify.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply, storedJson } from "../web/reply.ts";
import {
  chainRefusal,
  isCurrent,
  membersAtDeletion,
  membersOf,
  stepOf,
  storedMembers,
  storedSteps,
} from "./vault-chain.ts";

type WrappedKeys = NonNullable<z.infer<typeof LogAppend>["wrappedKeys"]>;

type Deps = { db: Db; now: () => number; notify?: Notify };
type Row = typeof vaultLog.$inferSelect;
type Refusal = "stale" | "forbidden" | "invalid" | "left";

const store = (deps: Deps) => {
  const { db } = deps;
  const vaultOf = (companyId: string, vaultId: string) =>
    db
      .select()
      .from(vaults)
      .where(and(eq(vaults.companyId, companyId), eq(vaults.id, vaultId)))
      .get();
  const rowsOf = (vaultId: string, from: Pick<Db, "select"> = db): Row[] =>
    from
      .select()
      .from(vaultLog)
      .where(eq(vaultLog.vaultId, vaultId))
      .orderBy(asc(vaultLog.seq))
      .all();
  const entriesOf = (rows: Row[]) => rows.map((row) => LogEntryWire.parse(JSON.parse(row.entry)));
  const seconds = () => Math.floor(deps.now() / 1000);
  /** A current member of a vault of the session's company */
  const isMemberNow = (c: Context<TenantEnv>, vaultId: string) =>
    vaultOf(c.var.session.companyId, vaultId) !== undefined &&
    isCurrent(storedMembers(db, vaultId).get(c.var.session.accountId), seconds());
  /** Whether the session may read the log: a current member, or one when the vault was deleted */
  const readsLog = (c: Context<TenantEnv>, vaultId: string) =>
    isMemberNow(c, vaultId) ||
    (vaultOf(c.var.session.companyId, vaultId)?.deletedAt != null &&
      isCurrent(
        membersAtDeletion(storedSteps(db, [vaultId]).get(vaultId) ?? []).get(
          c.var.session.accountId,
        ),
        seconds(),
      ));
  return { db, vaultOf, rowsOf, entriesOf, seconds, isMemberNow, readsLog };
};
type Store = ReturnType<typeof store>;

/** A rotation carries the new key for exactly the members the log names after it, once each */
const keysFitMembers = (entries: LogEntry[], keys: WrappedKeys) => {
  const members = membersOf(entries.map(stepOf));
  const ids = new Set(keys.map((key) => encodeBytes(key.accountId)));
  return (
    ids.size === keys.length && ids.size === members.size && [...ids].every((id) => members.has(id))
  );
};

const hasLeft = (c: Context<TenantEnv>, accountId: Uint8Array) =>
  c.var.scope.account(encodeBytes(accountId))?.leftAt != null;

/** Why this entry may not follow the stored ones; undefined when it may */
const refusal = (
  s: Store,
  c: Context<TenantEnv>,
  rows: Row[],
  entry: LogEntry,
  wrappedKeys: WrappedKeys | undefined,
): Refusal | undefined => {
  const { accountId, companyId } = c.var.session;
  if (encodeBytes(entry.signerId) !== accountId) return "forbidden";
  const prev = rows.at(-1)?.hash ?? Buffer.from(GENESIS_HASH);
  if (entry.seq !== rows.length || encodeBytes(entry.prevHash) !== encodeBytes(prev))
    return "stale";
  // verifyLog counts rights at the entry's signed time; the server also wants a current member
  // now, so no one whose access ran out appends with a backdated entry (review of K-305). Signed
  // times never go back, so a current member's rights are those verifyLog checks: a manager
  // anything, any member her own rekey with her renewed keys (P-12)
  const entries = s.entriesOf(rows);
  if (rows.length > 0) {
    if (!isCurrent(membersOf(entries.map(stepOf)).get(accountId), s.seconds())) return "forbidden";
  } else if (s.vaultOf(companyId, encodeBytes(entry.vaultId))?.createdBy !== accountId) {
    // Only who created the vault writes its genesis: no colleague takes a new vault over
    return "forbidden";
  }
  const refused = chainRefusal(s.db, companyId, entry.vaultId, [...entries, entry], s.seconds());
  if (refused) return refused;
  // Whoever left can never use it, and a vault handed over to them has nobody left to manage it
  const gives = entry.action === "add" || (entry.action === "role" && entry.role === "manage");
  if (gives && hasLeft(c, entry.accountId)) return "left";
  return wrappedKeys && !keysFitMembers([...entries, entry], wrappedKeys) ? "invalid" : undefined;
};

type Appended = z.infer<typeof LogAppend>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A body that fits its entry: a key with an add, keys with a rotation, a name with a rename */
const wellFormed = (vaultId: string, { entry, wrappedKey, wrappedKeys, name }: Appended) => {
  const takesKey = entry.action === "create" || entry.action === "add";
  // A rename comes with exactly the sealed name its entry commits to, nothing else with a name
  const named =
    entry.action === "rename"
      ? name !== undefined &&
        encodeBytes(nameCommitment(name)) === encodeBytes(entry.nameCommitment ?? new Uint8Array())
      : name === undefined;
  return (
    encodeBytes(entry.vaultId) === vaultId &&
    takesKey === (wrappedKey !== undefined) &&
    (entry.action === "rotate") === (wrappedKeys !== undefined) &&
    named
  );
};

/** The entry and what comes with it, in the transaction that checked it */
const storeEntry = (tx: Tx, now: number, vaultId: string, body: Appended) => {
  const { entry, wrappedKey, wrappedKeys, name } = body;
  const subject = encodeBytes(entry.accountId);
  tx.insert(vaultLog)
    .values({
      vaultId,
      seq: entry.seq,
      entry: JSON.stringify(toWire(entry)),
      hash: Buffer.from(entryHash(entry)),
      storedAt: now,
    })
    .run();
  // An add, or a role change that makes a member current again, answers their request; a role
  // change that leaves their time run out does not (review of K-305)
  const current = entry.validUntil === 0 || entry.validUntil > Math.floor(now / 1000);
  if (entry.action === "add" || (entry.action === "role" && current))
    tx.delete(vaultRequests)
      .where(and(eq(vaultRequests.vaultId, vaultId), eq(vaultRequests.accountId, subject)))
      .run();
  // Who is removed gets no key of the vault any more, not even the old ones (P-11)
  if (entry.action === "remove")
    tx.delete(vaultKeys)
      .where(and(eq(vaultKeys.vaultId, vaultId), eq(vaultKeys.accountId, subject)))
      .run();
  for (const key of wrappedKeys ?? [])
    tx.insert(vaultKeys)
      .values({
        vaultId,
        accountId: encodeBytes(key.accountId),
        epoch: entry.epoch,
        wrapped: Buffer.from(key.wrapped),
      })
      .run();
  // A member removed and added again in the same epoch gets the newly wrapped key
  if (wrappedKey)
    tx.insert(vaultKeys)
      .values({ vaultId, accountId: subject, epoch: entry.epoch, wrapped: Buffer.from(wrappedKey) })
      .onConflictDoUpdate({
        target: [vaultKeys.vaultId, vaultKeys.accountId, vaultKeys.epoch],
        set: { wrapped: Buffer.from(wrappedKey) },
      })
      .run();
  if (name)
    tx.update(vaults)
      .set({ name: Buffer.from(name), nameEpoch: entry.epoch })
      .where(eq(vaults.id, vaultId))
      .run();
  if (entry.action === "delete") dropContents(tx, vaultId, now);
};

/**
 * What follows a stored entry: a deletion stands in the audit log (P-20); whom a manager added
 * hears of it (K-602), and every other member of a rename or a deletion. The vault's name comes
 * from the client's own load.
 */
const announce = (
  c: Context<TenantEnv>,
  deps: Deps,
  entry: LogEntry,
  vaultId: string,
  heard: string[],
) => {
  if (entry.action === "delete")
    c.var.scope.audit({
      time: deps.now(),
      actor: c.var.session.accountId,
      action: "vault-deleted",
      subject: vaultId,
      signature: new Uint8Array(),
    });
  const news = NEWS[entry.action];
  if (news)
    (deps.notify ?? noNotify)({
      companyId: c.var.session.companyId,
      recipients: entry.action === "add" ? [encodeBytes(entry.accountId)] : heard,
      kind: news,
      subject: vaultId,
      actor: c.var.session.accountId,
    });
};

/** A vault of another company does not exist; a vault's row stays, so this is asked once */
const unknownVault = (s: Store, c: Context<TenantEnv>) =>
  s.vaultOf(c.var.session.companyId, c.req.param("vaultId") ?? "")
    ? undefined
    : refuse(c, "not-found", 404);

const append = (s: Store, deps: Deps) =>
  afterBody(
    (c, body) => {
      const vaultId = c.req.param("vaultId") ?? "";
      const parsed = LogAppend.safeParse(body);
      if (!parsed.success || !wellFormed(vaultId, parsed.data)) return refuse(c, "invalid", 400);
      const { entry, wrappedKeys } = parsed.data;
      const stored = s.db.transaction((tx) => {
        const rows = s.rowsOf(vaultId, tx);
        const refused = refusal(s, c, rows, entry, wrappedKeys);
        if (refused) return { refused, seq: rows.length, heard: [] };
        // Who hears of a rename or a deletion: the current members as they were before it
        const heard = [...membersOf(s.entriesOf(rows).map(stepOf))]
          .filter(([, member]) => isCurrent(member, s.seconds()))
          .map(([id]) => id);
        storeEntry(tx, deps.now(), vaultId, parsed.data);
        return { refused: undefined, seq: entry.seq, heard };
      });
      if (stored.refused === "stale")
        return reply(c, StaleLogWire, { error: "stale", seq: stored.seq }, 409);
      if (stored.refused === "forbidden") return refuse(c, "forbidden", 403);
      if (stored.refused) return refuse(c, stored.refused, 400);
      announce(c, deps, entry, vaultId, stored.heard);
      return reply(c, SeqWire, { seq: stored.seq }, 201);
    },
    (c) => unknownVault(s, c),
  );

const NEWS: Partial<Record<LogEntry["action"], NotificationKind>> = {
  add: "vault-added",
  rename: "vault-renamed",
  delete: "vault-deleted",
};

/**
 * What a deletion leaves of a vault (issue #177): its row, so the ID stays taken, and its log, the
 * signed proof for who was a member. Records, files, shares, keys, requests and the name go.
 */
const dropContents = (tx: Tx, vaultId: string, at: number) => {
  for (const table of [entryRecords, attachments, entryShares, vaultKeys, vaultRequests])
    tx.delete(table).where(eq(table.vaultId, vaultId)).run();
  tx.update(vaults)
    .set({ name: null, nameEpoch: null, deletedAt: at })
    .where(eq(vaults.id, vaultId))
    .run();
};

const keysOf = (s: Store, vaultId: string, accountId: string) =>
  s.db
    .select()
    .from(vaultKeys)
    .where(and(eq(vaultKeys.vaultId, vaultId), eq(vaultKeys.accountId, accountId)))
    .orderBy(asc(vaultKeys.epoch))
    .all();

/**
 * The vaults the session is a current member of, with their sealed names, then the company's
 * deleted ones it was a member of: only their log is left to read. A few queries for all vaults
 * together (issue #339); whoever holds a key without being a member any more gets nothing.
 */
const vaultsFor = (s: Store, c: Context<TenantEnv>) => {
  const { accountId, companyId } = c.var.session;
  const keys = s.db
    .select({ vaultId: vaultKeys.vaultId })
    .from(vaultKeys)
    .where(eq(vaultKeys.accountId, accountId))
    // In the order the account got them, as the app lists them
    .orderBy(sql`rowid`)
    .all();
  const held = [...new Set(keys.map((key) => key.vaultId))];
  const rows = s.db
    .select()
    .from(vaults)
    .where(
      and(
        eq(vaults.companyId, companyId),
        or(inArray(vaults.id, held), isNotNull(vaults.deletedAt)),
      ),
    )
    .all();
  const steps = storedSteps(
    s.db,
    rows.map((vault) => vault.id),
  );
  const now = s.seconds();
  const isIn = (members: ReturnType<typeof membersOf>) => isCurrent(members.get(accountId), now);
  const ours = new Map(rows.map((vault) => [vault.id, vault]));
  const named = held.flatMap((id) => {
    const vault = ours.get(id);
    if (!vault || !isIn(membersOf(steps.get(id) ?? []))) return [];
    return [{ id, name: vault.name && encodeBytes(vault.name), nameEpoch: vault.nameEpoch }];
  });
  const deleted = rows
    .filter(
      (vault) => vault.deletedAt !== null && isIn(membersAtDeletion(steps.get(vault.id) ?? [])),
    )
    .map(({ id }) => ({ id, name: null, nameEpoch: null, deleted: true as const }));
  return [...named, ...deleted];
};

export const logRoutes = (deps: Deps) => {
  const s = store(deps);
  return new Hono<TenantEnv>()
    .get("/vaults", (c) => reply(c, VaultListWire, { vaults: vaultsFor(s, c) }))
    .get("/vaults/:vaultId/log", (c) => {
      const vaultId = c.req.param("vaultId");
      if (!s.readsLog(c, vaultId)) return refuse(c, "not-found", 404);
      // As stored: each entry was written as toWire gives it, once it had passed every check
      const entries = s.rowsOf(vaultId).map((row) => storedJson(LogEntryWire, row.entry));
      return reply(c, VaultLogWire, { entries });
    })
    .get("/vaults/:vaultId/keys", (c) => {
      const vaultId = c.req.param("vaultId");
      if (!s.isMemberNow(c, vaultId)) return refuse(c, "not-found", 404);
      const rows = keysOf(s, vaultId, c.var.session.accountId);
      return reply(c, VaultKeysWire, {
        keys: rows.map((row) => ({ epoch: row.epoch, wrapped: encodeBytes(row.wrapped) })),
      });
    })
    .post("/vaults/:vaultId/log", append(s, deps));
};
