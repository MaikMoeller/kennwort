/**
 * The sync API under /api (K-204, docs/sicherheitsdesign.md P-21): vaults, entry records with all
 * their versions, and a live stream (SSE) that names each new version. The server checks what it
 * can without keys: the company, that the session is a current member of the vault by its stored
 * log (to read) and an editor or manager (to write), the next version number, that the session
 * signed as itself, that nothing but a tombstone follows a tombstone and that a tombstone, which
 * makes the server delete, carries its author's signature; other signatures, roles and contents
 * are still the client's to check (P-09).
 */
import {
  AgesWire,
  ConflictWire,
  DoneWire,
  type EntryRecord,
  encodeBytes,
  isSignedBy,
  isTombstone,
  LimitWire,
  MissingAttachmentsWire,
  PushedRecord,
  RecordsWire,
  recordToWire,
  VaultIdWire,
  VersionsWire,
} from "@kennwort/core";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Db } from "../db/database.ts";
import { accountKeys } from "../db/schema.ts";
import {
  type Limits,
  limitReached,
  limitRecord,
  REWRITE_STORAGE_FACTOR,
  type UsageMeter,
} from "../limits/limits.ts";
import type { NotificationHub } from "../notifications/notify.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import type { Hub, LiveChange } from "./hub.ts";
import { currentEpoch, currentMembers } from "./vault-chain.ts";

export type SyncDeps = {
  db: Db;
  hub: Hub;
  /** The accounts' own live channels (P-24): each member's hears which vault changed */
  accounts?: NotificationHub;
  now: () => number;
  keepAliveMs?: number;
  /** What a company and an account may store, and what the company has stored (#181) */
  limits: Limits;
  usage: UsageMeter;
};

/** The current members of a vault of the session's company by its stored log (K-305) */
const membersIn = (db: Db, c: Context<TenantEnv>, vaultId: string, now: number) =>
  c.var.scope.vault(vaultId)
    ? currentMembers(db, vaultId, Math.floor(now / 1000))
    : new Map<string, never>();
type Members = ReturnType<typeof membersIn>;

/** The session's role in the vault by its stored log, if it is a current member (K-305) */
export const roleIn = (db: Db, c: Context<TenantEnv>, vaultId: string, now: number) =>
  membersIn(db, c, vaultId, now).get(c.var.session.accountId)?.role;

/**
 * Who may hear of a new version in a vault of the writer's company: its current members by the
 * stored log who have not left the company. Once per change, so a write costs the same whether
 * one device listens or a hundred (K-702), and with one query for all members (issue #339)
 */
const audienceOf = (c: Context<TenantEnv>, members: Members) =>
  new Set(
    c.var.scope
      .accounts()
      .filter((account) => account.leftAt === null && members.has(account.id))
      .map((account) => account.id),
  );

/**
 * Whether the record carries its author's signature, by the key the server holds for the account.
 * Asked only of what makes the server delete, a tombstone or a version that says which files the
 * entry still has: a session alone, a stolen token
 * without the account's keys, then deletes nothing (P-09). A renewal of the keys ends the
 * account's other sessions (P-12), so whoever writes now signs with the key held now
 */
const signedByAuthor = (db: Db, record: EntryRecord) => {
  const keys = db
    .select({ edPublicKey: accountKeys.edPublicKey })
    .from(accountKeys)
    .where(eq(accountKeys.accountId, encodeBytes(record.author)))
    .get();
  return (
    keys !== undefined && isSignedBy({ edPublicKey: new Uint8Array(keys.edPublicKey) }, record)
  );
};

type Refused = {
  current?: EntryRecord | undefined;
  epoch?: boolean;
  missing?: string[];
  deleted?: boolean;
};
/** Why a record was not stored, with the version the server holds */
const conflict = (c: Context<TenantEnv>, refused: Refused) => {
  const current = refused.current ? recordToWire(refused.current) : null;
  // A record in another epoch than the log's: an older key may be with someone who left
  if (refused.epoch) return reply(c, ConflictWire, { error: "epoch", current }, 409);
  // Files it names that are not here whole, or files a tombstone says nothing of (P-29)
  if (refused.missing)
    return reply(
      c,
      MissingAttachmentsWire,
      { error: "attachments", missing: refused.missing, current },
      409,
    );
  // An entry above a tombstone: what was deleted for good does not come back (P-09)
  return reply(c, ConflictWire, refused.deleted ? { error: "deleted", current } : { current }, 409);
};

/**
 * Stores the next version of an entry. A client that knows files names beside it every file the
 * version names (P-29); that claims and releases files, so like a tombstone it takes its author's
 * signature
 */
const putRecord = ({ db, hub, accounts, now, limits, usage }: SyncDeps) => {
  // A reader or a non-member could only fill the history with versions clients refuse
  const notWriting = (c: Context<TenantEnv>, members: Members) => {
    const role = members.get(c.var.session.accountId)?.role;
    if (!role) return refuse(c, "not-found", 404);
    return role === "edit" || role === "manage" ? undefined : refuse(c, "forbidden", 403);
  };
  return afterBody(
    (c, body) => {
      const vaultId = c.req.param("vaultId") ?? "";
      const members = membersIn(db, c, vaultId, now());
      const refused = notWriting(c, members);
      if (refused) return refused;
      const parsed = PushedRecord.safeParse(body);
      if (!parsed.success || encodeBytes(parsed.data.vaultId) !== vaultId)
        return refuse(c, "invalid", 400);
      const { attachments, ...record } = parsed.data;
      const named = attachments?.map(encodeBytes);
      // Signed as someone else: the client would refuse it anyway, the server does not store it
      if (encodeBytes(record.author) !== c.var.session.accountId)
        return refuse(c, "forbidden", 403);
      if (isTombstone(record) && named?.length) return refuse(c, "invalid", 400);
      if ((isTombstone(record) || named) && !signedByAuthor(db, record))
        return refuse(c, "forbidden", 403);
      const { companyId } = c.var.session;
      const used = usage.bytes(companyId);
      const room = {
        versions: limits.entryVersions,
        bytes: limits.companyBytes - used,
        rewriteBytes: REWRITE_STORAGE_FACTOR * limits.companyBytes - used,
      };
      const appended = c.var.scope.append(record, now(), currentEpoch(db, vaultId), room, named);
      if (!appended) return refuse(c, "not-found", 404);
      if ("limit" in appended) return reply(c, LimitWire, limitReached(appended.limit), 403);
      if (!appended.stored) return conflict(c, appended);
      usage.add(companyId, appended.bytes);
      const audience = audienceOf(c, members);
      hub.publish(vaultId, {
        entryId: encodeBytes(record.entryId),
        version: record.version,
        audience,
      });
      // One stream per account serves every vault: an app with many vaults needs no more (P-21)
      const news = { vault: vaultId, by: c.var.session.sessionId };
      for (const accountId of audience) accounts?.publish(accountId, news);
      return reply(c, DoneWire, { stored: true });
    },
    (c) => notWriting(c, membersIn(db, c, c.req.param("vaultId") ?? "", now())),
  );
};

export const syncRoutes = (deps: SyncDeps) => {
  const { db, hub, now, keepAliveMs = 20_000, limits } = deps;
  return new Hono<TenantEnv>()
    .post(
      "/vaults",
      afterBody((c, body) => {
        const parsed = VaultIdWire.safeParse(body);
        if (!parsed.success) return refuse(c, "invalid", 400);
        const id = encodeBytes(parsed.data.id);
        const at = now();
        const created = c.var.scope.createVault(id, at, c.var.session.accountId, limits);
        if (created === "taken") return refuse(c, "taken", 409);
        if (created !== "created") return reply(c, LimitWire, limitReached(created), 403);
        c.var.scope.audit({
          time: at,
          actor: c.var.session.accountId,
          action: "vault-created",
          subject: id,
          signature: new Uint8Array(),
        });
        return reply(c, VaultIdWire, { id }, 201);
      }),
    )
    .get("/vaults/:vaultId/records", (c) => {
      if (!roleIn(db, c, c.req.param("vaultId"), now())) return refuse(c, "not-found", 404);
      const records = c.var.scope.latest(c.req.param("vaultId"));
      return records
        ? reply(c, RecordsWire, records.map(recordToWire))
        : refuse(c, "not-found", 404);
    })
    .get("/vaults/:vaultId/ages", (c) => {
      const vaultId = c.req.param("vaultId");
      if (!roleIn(db, c, vaultId, now())) return refuse(c, "not-found", 404);
      return reply(c, AgesWire, c.var.scope.ages(vaultId, now()));
    })
    .get("/vaults/:vaultId/entries/:entryId/versions", (c) => {
      if (!roleIn(db, c, c.req.param("vaultId"), now())) return refuse(c, "not-found", 404);
      // Each version with the time this server stored it, for the entry's history (#194)
      const history = c.var.scope.history(c.req.param("vaultId"), c.req.param("entryId"));
      return history
        ? reply(
            c,
            VersionsWire,
            history.map(({ record, storedAt }) => ({ ...recordToWire(record), storedAt })),
          )
        : refuse(c, "not-found", 404);
    })
    .put("/vaults/:vaultId/records", limitRecord, putRecord(deps))
    .get("/vaults/:vaultId/events", (c) => {
      const vaultId = c.req.param("vaultId");
      if (!roleIn(db, c, vaultId, now())) return refuse(c, "not-found", 404);
      return streamSSE(c, async (stream) => {
        // Someone removed, or whose time ran out, hears nothing more: checked before every
        // change and every ping, and then the stream ends (review of the members-only sync).
        // So does someone who left the company with the stream still open (review of K-307)
        // A change brings who may hear it, worked out once for all streams; a ping checks itself
        const stillMember = (audience?: LiveChange["audience"]) => {
          const { accountId } = c.var.session;
          const allowed = audience
            ? audience.has(accountId)
            : c.var.scope.account(accountId)?.leftAt == null && roleIn(db, c, vaultId, now());
          if (allowed) return true;
          stream.abort();
          return false;
        };
        const unsubscribe = hub.subscribe(vaultId, ({ entryId, version, audience }) => {
          if (stillMember(audience))
            void stream.writeSSE({ event: "record", data: JSON.stringify({ entryId, version }) });
        });
        stream.onAbort(unsubscribe);
        // "ready" once listening, so a client knows no change after this one is missed
        await stream.writeSSE({ event: "ready", data: "" });
        while (!stream.aborted) {
          await stream.sleep(keepAliveMs);
          if (!stream.aborted && stillMember()) await stream.writeSSE({ event: "ping", data: "" });
        }
      });
    });
};
