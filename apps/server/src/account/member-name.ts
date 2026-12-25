/**
 * A member's signed name (#190, docs/sicherheitsdesign.md P-07, F-06 v2): an owner's or admin's
 * client signs a new certificate with the name, for the same keys and role. The server keeps it in
 * place of the one before and hands it out; it takes it only from an owner or admin, only under the
 * company's root, only later than the certificate it replaces, and only this step changes a name
 * (a new role or root carries it, see members.ts and root.ts). Who trusts a name checks the
 * certificate itself: none of this makes the server's word a name.
 */
import {
  bytes,
  type Certificate,
  CertificateWire,
  DoneWire,
  isCertified,
  toWire,
} from "@kennwort/core";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { accountKeys } from "../db/schema.ts";
import { afterBody, onlyRoles } from "../tenancy/after-body.ts";
import { refuse, reply } from "../web/reply.ts";

/** The name of a stored certificate; undefined when it signs none (v1) or does not parse */
export const storedName = (certificate: string | null) =>
  certificate === null ? undefined : CertificateWire.safeParse(JSON.parse(certificate)).data?.name;

/** The same certificate again but for the name and a later time, signed by the company's root */
const renames = (root: Uint8Array, old: Certificate, next: Certificate) =>
  next.name !== undefined &&
  next.issuedAt > old.issuedAt &&
  next.role === old.role &&
  (["accountId", "companyId", "xwingPublicKey", "edPublicKey"] as const).every(
    (field) => toWire(next)[field] === toWire(old)[field],
  ) &&
  isCertified(root, next);

/** PUT /api/members/:id/name: an owner or admin gives a certified member its signed name */
export const nameMember = (db: Db, now: () => number) =>
  afterBody(
    (c, body) => {
      const { scope, session } = c.var;
      const me = scope.account(session.accountId);
      if (!me || (me.role !== "owner" && me.role !== "admin")) return refuse(c, "forbidden", 403);
      const member = scope.account(c.req.param("id") ?? "");
      if (!member) return refuse(c, "not-found", 404);
      const parsed = CertificateWire.safeParse(body);
      if (!parsed.success) return refuse(c, "invalid", 400);
      if (member.leftAt !== null) return refuse(c, "left", 409);
      const keys = db.select().from(accountKeys).where(eq(accountKeys.accountId, member.id)).get();
      const old = CertificateWire.safeParse(JSON.parse(keys?.certificate ?? "null"));
      if (!keys?.certificate || !old.success) return refuse(c, "not-certified", 409);
      const root = bytes(32).safeParse(scope.company()?.rootPublicKey);
      if (!root.success || !renames(root.data, old.data, parsed.data))
        return refuse(c, "invalid", 400);
      // Only in place of the certificate it was made from: a role given meanwhile is not undone
      const stored = db
        .update(accountKeys)
        .set({ certificate: JSON.stringify(toWire(parsed.data)), updatedAt: now() })
        .where(
          and(eq(accountKeys.accountId, member.id), eq(accountKeys.certificate, keys.certificate)),
        )
        .returning()
        .get();
      if (!stored) return refuse(c, "stale", 409);
      scope.audit({
        time: now(),
        actor: me.id,
        action: "member-renamed",
        subject: member.id,
        signature: new Uint8Array(),
      });
      return reply(c, DoneWire, { named: true });
    },
    onlyRoles("owner", "admin"),
  );
