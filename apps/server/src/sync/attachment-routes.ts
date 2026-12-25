/**
 * Attached files under /api (#195, docs/sicherheitsdesign.md P-29): an editor announces a file with
 * its padded length, uploads its sealed chunks in order, and the version of the entry that names it
 * claims it (routes.ts, PUT records). Members of the vault read it, and whoever holds a valid share
 * of the entry. The server checks who, how much and that every chunk is as long as it must be; what
 * is in them only the entry's digest tells, on the client.
 */

import {
  AttachmentAnnouncement,
  bytes,
  ChunkRefusedWire,
  chunkIndex,
  chunkLength,
  DoneWire,
  encodeBytes,
  isTombstone,
  LimitWire,
  UploadProgressWire,
} from "@kennwort/core";
import { type Context, Hono } from "hono";
import type { Db } from "../db/database.ts";
import { type Limits, limitChunk, limitReached } from "../limits/limits.ts";
import { afterBody, afterBytes } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import type { Entry } from "./attachment-scope.ts";
import { roleIn } from "./routes.ts";

type Deps = { db: Db; now: () => number; limits: Limits };
type Env = Context<TenantEnv>;

const mayWrite = (role: string) => role === "edit" || role === "manage";

const entryOf = (c: Env): Entry => ({
  vaultId: c.req.param("vaultId") ?? "",
  entryId: c.req.param("entryId") ?? "",
});
const isEntryId = (text: string) => bytes(16).safeParse(text).success;

/** Refuses who may not write in the vault now */
const notWriting = ({ db, now }: Deps, c: Env) => {
  const role = roleIn(db, c, entryOf(c).vaultId, now());
  if (!role) return refuse(c, "not-found", 404);
  return mayWrite(role) ? undefined : refuse(c, "forbidden", 403);
};

const announce = (deps: Deps) =>
  afterBody(
    (c, body) => {
      const refused = notWriting(deps, c);
      if (refused) return refused;
      const entry = entryOf(c);
      if (!isEntryId(entry.entryId)) return refuse(c, "not-found", 404);
      const parsed = AttachmentAnnouncement.safeParse(body);
      if (!parsed.success) return refuse(c, "invalid", 400);
      const { scope, session } = c.var;
      const file = {
        ...entry,
        id: encodeBytes(parsed.data.id),
        length: parsed.data.length,
        createdBy: session.accountId,
      };
      // Deleted for good: no version will ever claim a file for it (P-09)
      const newest = scope.newest(entry.vaultId, entry.entryId);
      if (newest && isTombstone(newest)) return refuse(c, "deleted", 409);
      const result = scope.announceAttachment(file, deps.now(), deps.limits);
      if (result === "taken") return refuse(c, "taken", 409);
      if (result === "announced") return reply(c, UploadProgressWire, { next: 0 }, 201);
      if ("limit" in result) return reply(c, LimitWire, limitReached(result.limit), 403);
      return reply(c, UploadProgressWire, { next: result.next });
    },
    (c) => notWriting(deps, c),
  );

/** The open upload in the path, the session's own, or the answer why it takes no chunk */
const ownUpload = (deps: Deps, c: Env) => {
  const refused = notWriting(deps, c);
  if (refused) return { refused };
  const file = c.var.scope.attachment(entryOf(c), c.req.param("id") ?? "");
  // An upload is the announcer's alone
  if (file?.createdBy !== c.var.session.accountId) return { refused: refuse(c, "not-found", 404) };
  if (file.claimedAt !== null) return { refused: refuse(c, "claimed", 409) };
  return { file };
};

const storeChunk = (deps: Deps) =>
  afterBytes(
    (c, chunk) => {
      const { file, refused } = ownUpload(deps, c);
      if (refused) return refused;
      const index = chunkIndex(c.req.param("index") ?? "");
      if (chunkLength(file.length, index) !== chunk.length) return refuse(c, "invalid", 400);
      const stored = c.var.scope.storeChunk(file.id, index, chunk);
      return stored.error === undefined
        ? reply(c, UploadProgressWire, stored)
        : reply(c, ChunkRefusedWire, stored, 409);
    },
    (c) => ownUpload(deps, c).refused,
  );

/** Ends one's own upload; whoever may no longer write may still give back the room it takes */
const cancel =
  ({ db, now }: Deps) =>
  (c: Env) => {
    const entry = entryOf(c);
    const { scope, session } = c.var;
    const file = roleIn(db, c, entry.vaultId, now())
      ? scope.attachment(entry, c.req.param("id") ?? "")
      : undefined;
    if (file?.createdBy !== session.accountId) return refuse(c, "not-found", 404);
    return scope.cancelAttachment(file.id)
      ? reply(c, DoneWire, { cancelled: true })
      : refuse(c, "claimed", 409);
  };

/** The chunk in the path, of a file some version of the entry has claimed */
const serveChunk = (c: Env, entry: Entry, withReleased: boolean) => {
  const file = c.var.scope.attachment(entry, c.req.param("id") ?? "");
  const index = chunkIndex(c.req.param("index") ?? "");
  const readable = file?.claimedAt != null && (withReleased || file.releasedAt === null);
  const exists = readable && chunkLength(file.length, index) !== undefined;
  const chunk = exists ? c.var.scope.chunk(file.id, index) : undefined;
  if (!chunk) return refuse(c, "not-found", 404);
  return c.body(new Uint8Array(chunk), 200, {
    "content-type": "application/octet-stream",
    "cache-control": "no-store",
  });
};

export const attachmentRoutes = (deps: Deps) => {
  const { db, now } = deps;
  return new Hono<TenantEnv>()
    .post("/vaults/:vaultId/entries/:entryId/attachments", announce(deps))
    .delete("/vaults/:vaultId/entries/:entryId/attachments/:id", cancel(deps))
    .put(
      "/vaults/:vaultId/entries/:entryId/attachments/:id/chunks/:index",
      limitChunk,
      storeChunk(deps),
    )
    .get("/vaults/:vaultId/entries/:entryId/attachments/:id/chunks/:index", (c) => {
      const entry = entryOf(c);
      // A released file too: an earlier version of the entry still names it
      return roleIn(db, c, entry.vaultId, now())
        ? serveChunk(c, entry, true)
        : refuse(c, "not-found", 404);
    })
    .get("/shared/:vaultId/:entryId/attachments/:id/chunks/:index", (c) => {
      const entry = entryOf(c);
      const { scope, session } = c.var;
      const seconds = Math.floor(now() / 1000);
      // A share opens the newest version only (P-10), so only the files that one names
      return scope.isSharedWith(session.accountId, entry.vaultId, entry.entryId, seconds)
        ? serveChunk(c, entry, false)
        : refuse(c, "not-found", 404);
    });
};
