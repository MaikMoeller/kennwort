/**
 * The audit log under /api (K-205, P-20): the log for owners, admins and auditors, and the
 * client actions a client signs itself. The server checks who may read and that a signed action
 * names the session as actor and carries the account's current key, and takes an export only from
 * owners and admins (K-504, #184); whoever verifies the chain checks the signature again.
 * It offers no filter: the page filters on the device, over lines it checked, so the server cannot
 * leave out one unseen (#184). The log is read in pages, and an account signs only so many actions
 * a day (#181): both keep one request, and one account, from costing the server more than a page of
 * memory or a bounded part of the disk.
 */
import { AuditText, bytes, CLIENT_ACTIONS, toWire } from "@kennwort/core";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { AUDIT_EVENTS_PER_DAY } from "../limits/limits.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import type { CompanyScope } from "../tenancy/scope.ts";
import { signedWithCurrentKey } from "./current-key.ts";
import { refusalOf } from "./export-access.ts";

const REFUSAL_STATUS = { invalid: 400, forbidden: 403, "not-found": 404 } as const;

/** Events per page of GET /api/audit: as many unless `limit` asks for fewer, never more */
export const AUDIT_PAGE = { max: 500 };
const DAY_MS = 24 * 60 * 60 * 1000;
const whole = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform(Number);
const PageQuery = z
  .object({
    /** The first sequence number of the page; the log from its start without one */
    from: whole.optional(),
    /** Instead of `from`: the page that ends before this number, or with the newest event */
    before: z.union([z.literal("end"), whole]).optional(),
    limit: whole.pipe(z.number().min(1)).default(AUDIT_PAGE.max),
  })
  .refine((query) => query.from === undefined || query.before === undefined);

/** A page from `from` on, with the number the next one starts at; null after the last */
const pageFrom = (scope: CompanyScope, from: number, limit: number) => {
  // One more than the page says whether another page follows
  const events = scope.auditPage(from, limit + 1);
  return { events: events.slice(0, limit), next: events[limit]?.seq ?? null };
};

/** The page before `before`, oldest first, with the `before` of the page before it (#184) */
const pageBefore = (scope: CompanyScope, before: number | "end", limit: number) => {
  const events = scope.auditPageBefore(before, limit);
  return { events, previous: events[0]?.seq || null };
};

const ClientEventRequest = z.object({
  action: z.enum(CLIENT_ACTIONS),
  subject: AuditText.pipe(z.string().min(1).max(200)),
  signature: bytes(65),
});

export const auditRoutes = ({ db, now }: { db: Db; now: () => number }) =>
  new Hono<TenantEnv>()
    .get("/audit", (c) => {
      const me = c.var.scope.account(c.var.session.accountId);
      if (!me || (me.role !== "owner" && me.role !== "admin"))
        return c.json({ error: "forbidden" }, 403);
      const query = PageQuery.safeParse(c.req.query());
      if (!query.success) return c.json({ error: "invalid" }, 400);
      const limit = Math.min(query.data.limit, AUDIT_PAGE.max);
      const { from = 0, before } = query.data;
      const { events, ...place } =
        before === undefined
          ? pageFrom(c.var.scope, from, limit)
          : pageBefore(c.var.scope, before, limit);
      return c.json({
        companyId: c.var.session.companyId,
        events: events.map((event) => toWire(event)),
        ...place,
      });
    })
    .post(
      "/audit",
      afterBody((c, body) => {
        const parsed = ClientEventRequest.safeParse(body);
        if (!parsed.success) return c.json({ error: "invalid" }, 400);
        const { action, subject, signature } = parsed.data;
        const who = {
          companyId: c.var.session.companyId,
          role: c.var.scope.account(c.var.session.accountId)?.role,
        };
        const refused = refusalOf(db, who, action, subject);
        if (refused) return c.json({ error: refused }, REFUSAL_STATUS[refused]);
        // A signed action happens once; the same subject again would read as a replay (P-20)
        if (c.var.scope.auditHas(action, subject)) return c.json({ error: "duplicate" }, 409);
        const at = now();
        const today = c.var.scope.auditCount(c.var.session.accountId, CLIENT_ACTIONS, at - DAY_MS);
        if (today >= AUDIT_EVENTS_PER_DAY) return c.json({ error: "too-many-requests" }, 429);
        const { accountId, companyId } = c.var.session;
        if (!signedWithCurrentKey(db, { companyId, actor: accountId, action, subject, signature }))
          return c.json({ error: "bad-signature" }, 403);
        const event = c.var.scope.audit({
          time: at,
          actor: c.var.session.accountId,
          action,
          subject,
          signature,
        });
        return c.json({ seq: event.seq }, 201);
      }),
    );
