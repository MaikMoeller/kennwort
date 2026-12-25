/**
 * Sharing a single entry (K-305 part 6, docs/sicherheitsdesign.md P-10): an editor or manager of
 * the vault stores a share they signed for a colleague of the same company; the recipient lists
 * their shares and fetches the newest record of exactly the shared entries, nothing else of the
 * vault. Signature, binding and the entry key are the recipient's client to check (openShared).
 */
import {
  DoneWire,
  EntryRecord,
  encodeBytes,
  isTombstone,
  recordToWire,
  Share,
  SharesWire,
  shareToWire,
} from "@kennwort/core";
import type { Context } from "hono";
import { Hono } from "hono";
import type { Db } from "../db/database.ts";
import { type Notify, noNotify } from "../notifications/notify.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import { roleIn } from "./routes.ts";

type Deps = { db: Db; now: () => number; notify?: Notify };
type Env = Context<TenantEnv>;

const mayShare = (role: string | undefined) => role === "edit" || role === "manage";

const place = (c: Env) => ({
  vaultId: c.req.param("vaultId") ?? "",
  entryId: c.req.param("entryId") ?? "",
});

/** Why the server does not store this share for the entry in the path; undefined when it does */
const refusal = (c: Env, share: Share, vaultId: string, entryId: string) => {
  const inPath = encodeBytes(share.vaultId) === vaultId && encodeBytes(share.entryId) === entryId;
  if (!inPath) return [{ error: "invalid" }, 400] as const;
  // Signed as someone else: the recipient would refuse it anyway, the server does not store it
  if (encodeBytes(share.sharer) !== c.var.session.accountId)
    return [{ error: "forbidden" }, 403] as const;
  const recipient = encodeBytes(share.recipient);
  const account = c.var.scope.account(recipient);
  if (recipient === c.var.session.accountId || !account)
    return [{ error: "invalid" }, 400] as const;
  // Whoever left can never read it; leaving deleted the shares they had
  if (account.leftAt !== null) return [{ error: "left" }, 400] as const;
  const newest = c.var.scope.versions(vaultId, entryId)?.at(-1);
  // Nothing to share: no such entry, or one deleted for good (P-09)
  if (!newest || isTombstone(newest)) return [{ error: "not-found" }, 404] as const;
  return undefined;
};

export const shareRoutes = ({ db, now, notify = noNotify }: Deps) => {
  const seconds = () => Math.floor(now() / 1000);
  /** Only who may change the entry hands out its key; a reader could not revoke it later */
  const notSharing = (c: Env) => {
    const role = roleIn(db, c, place(c).vaultId, now());
    if (!role) return refuse(c, "not-found", 404);
    return mayShare(role) ? undefined : refuse(c, "forbidden", 403);
  };
  return new Hono<TenantEnv>()
    .put(
      "/vaults/:vaultId/entries/:entryId/shares",
      afterBody((c, body) => {
        const { vaultId, entryId } = place(c);
        const notAllowed = notSharing(c);
        if (notAllowed) return notAllowed;
        const parsed = Share.safeParse(body);
        if (!parsed.success) return refuse(c, "invalid", 400);
        const refused = refusal(c, parsed.data, vaultId, entryId);
        if (refused) return refuse(c, refused[0].error, refused[1]);
        const recipient = encodeBytes(parsed.data.recipient);
        // A share made anew (a new key after a rotation) is no news to its recipient (K-602)
        const known = c.var.scope
          .shares(vaultId, entryId)
          .some((share) => encodeBytes(share.recipient) === recipient);
        c.var.scope.share(parsed.data, now());
        if (!known)
          notify({
            companyId: c.var.session.companyId,
            recipients: [recipient],
            kind: "share-received",
            subject: entryId,
            actor: c.var.session.accountId,
          });
        return reply(c, DoneWire, { stored: true });
      }, notSharing),
    )
    .get("/vaults/:vaultId/entries/:entryId/shares", (c) => {
      const { vaultId, entryId } = c.req.param();
      if (!roleIn(db, c, vaultId, now())) return refuse(c, "not-found", 404);
      return reply(c, SharesWire, {
        shares: c.var.scope.shares(vaultId, entryId).map(shareToWire),
      });
    })
    .delete("/vaults/:vaultId/entries/:entryId/shares/:recipient", (c) => {
      const { vaultId, entryId, recipient } = c.req.param();
      const refused = notSharing(c);
      if (refused) return refused;
      c.var.scope.unshare(vaultId, entryId, recipient);
      return reply(c, DoneWire, { ok: true });
    })
    .get("/shared", (c) =>
      reply(c, SharesWire, {
        shares: c.var.scope.sharedWith(c.var.session.accountId, seconds()).map(shareToWire),
      }),
    )
    .get("/shared/:vaultId/:entryId", (c) => {
      const { vaultId, entryId } = c.req.param();
      // Without a valid share the entry does not exist for this account: the same answer either way
      if (!c.var.scope.isSharedWith(c.var.session.accountId, vaultId, entryId, seconds()))
        return refuse(c, "not-found", 404);
      const record = c.var.scope.versions(vaultId, entryId)?.at(-1);
      return record ? reply(c, EntryRecord, recordToWire(record)) : refuse(c, "not-found", 404);
    });
};
