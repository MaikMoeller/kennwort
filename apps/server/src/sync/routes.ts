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
  bytes,
  type EntryRecord,
  encodeBytes,
  isSignedBy,
  isTombstone,
  PushedRecord,
  recordToWire,
} from "@kennwort/core";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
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

const VaultRequest = z.object({ id: bytes(16) });

const notFound = { error: "not-found" } as const;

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
 * one device listens or a hundred (K-702)
 */
const audienceOf = (c: Context<TenantEnv>, members: Members) =>
  new Set([...members.keys()].filter((id) => c.var.scope.account(id)?.leftAt == null));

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

/**
 * Stores the next version of an entry. A client that knows files names beside it every file the
 * version names (P-29); that claims and releases files, so like a tombstone it takes its author's
 * signature
 */
const putRecord = ({ db, hub, accounts, now, limits, usage }: SyncDeps) => {
  // A reader or a non-member could only fill the history with versions clients refuse
  const notWriting = (c: Context<TenantEnv>, members: Members) => {
    const role = members.get(c.var.session.accountId)?.role;
    if (!role) return c.json(notFound, 404);
    return role === "edit" || role === "manage" ? undefined : c.json({ error: "forbidden" }, 403);
  };
  return afterBody(
    (c, body) => {
      const vaultId = c.req.param("vaultId") ?? "";
      const members = membersIn(db, c, vaultId, now());
      const refused = notWriting(c, members);
      if (refused) return refused;
      const parsed = PushedRecord.safeParse(body);
      if (!parsed.success || encodeBytes(parsed.data.vaultId) !== vaultId)
        return c.json({ error: "invalid" }, 400);
      const { attachments, ...record } = parsed.data;
      const named = attachments?.map(encodeBytes);
      // Signed as someone else: the client would refuse it anyway, the server does not store it
      if (encodeBytes(record.author) !== c.var.session.accountId)
        return c.json({ error: "forbidden" }, 403);
      if (isTombstone(record) && named?.length) return c.json({ error: "invalid" }, 400);
      if ((isTombstone(record) || named) && !signedByAuthor(db, record))
        return c.json({ error: "forbidden" }, 403);
      const { companyId } = c.var.session;
      const used = usage.bytes(companyId);
      const room = {
        versions: limits.entryVersions,
        bytes: limits.companyBytes - used,
        rewriteBytes: REWRITE_STORAGE_FACTOR * limits.companyBytes - used,
      };
      const appended = c.var.scope.append(record, now(), currentEpoch(db, vaultId), room, named);
      if (!appended) return c.json(notFound, 404);
      if ("limit" in appended) return c.json(limitReached(appended.limit), 403);
      if (!appended.stored) {
        const current = appended.current ? recordToWire(appended.current) : null;
        // A record in another epoch than the log's: an older key may be with someone who left
        if (appended.epoch) return c.json({ error: "epoch", current }, 409);
        // Files it names that are not here whole, or files a tombstone says nothing of (P-29)
        if (appended.missing)
          return c.json({ error: "attachments", missing: appended.missing, current }, 409);
        // An entry above a tombstone: what was deleted for good does not come back (P-09)
        return appended.deleted
          ? c.json({ error: "deleted", current }, 409)
          : c.json({ current }, 409);
      }
      usage.add(companyId, appended.bytes);
      const audience = audienceOf(c, members);
      hub.publish(vaultId, {
        entryId: encodeBytes(record.entryId),
        version: record.version,
        audience,
      });
      // One stream per account serves every vault: an app with many vaults needs no more (P-21)
      for (const accountId of audience) accounts?.publish(accountId, { vault: vaultId });
      return c.json({ stored: true });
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
        const parsed = VaultRequest.safeParse(body);
        if (!parsed.success) return c.json({ error: "invalid" }, 400);
        const id = encodeBytes(parsed.data.id);
        const at = now();
        const created = c.var.scope.createVault(id, at, c.var.session.accountId, limits);
        if (created === "taken") return c.json({ error: "taken" }, 409);
        if (created !== "created") return c.json(limitReached(created), 403);
        c.var.scope.audit({
          time: at,
          actor: c.var.session.accountId,
          action: "vault-created",
          subject: id,
          signature: new Uint8Array(),
        });
        return c.json({ id }, 201);
      }),
    )
    .get("/vaults/:vaultId/records", (c) => {
      if (!roleIn(db, c, c.req.param("vaultId"), now())) return c.json(notFound, 404);
      const records = c.var.scope.latest(c.req.param("vaultId"));
      return records ? c.json(records.map(recordToWire)) : c.json(notFound, 404);
    })
    .get("/vaults/:vaultId/ages", (c) => {
      const vaultId = c.req.param("vaultId");
      if (!roleIn(db, c, vaultId, now())) return c.json(notFound, 404);
      return c.json(c.var.scope.ages(vaultId, now()));
    })
    .get("/vaults/:vaultId/entries/:entryId/versions", (c) => {
      if (!roleIn(db, c, c.req.param("vaultId"), now())) return c.json(notFound, 404);
      const records = c.var.scope.versions(c.req.param("vaultId"), c.req.param("entryId"));
      return records ? c.json(records.map(recordToWire)) : c.json(notFound, 404);
    })
    .put("/vaults/:vaultId/records", limitRecord, putRecord(deps))
    .get("/vaults/:vaultId/events", (c) => {
      const vaultId = c.req.param("vaultId");
      if (!roleIn(db, c, vaultId, now())) return c.json(notFound, 404);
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
