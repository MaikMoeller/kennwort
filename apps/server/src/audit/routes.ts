/**
 * The audit log under /api (K-205, P-20): the export for owners, admins and auditors, and the
 * client actions a client signs itself. The server checks who may read and that a signed action
 * names the session as actor, and takes an export only from owners and admins (K-504); the
 * signature is checked by whoever verifies the chain. The log is read in pages, and an account
 * signs only so many actions a day (#181): both keep one request, and one account, from costing
 * the server more than a page of memory or a bounded part of the disk.
 */
import { AuditText, bytes, CLIENT_ACTIONS, toWire } from "@kennwort/core";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { AUDIT_EVENTS_PER_DAY } from "../limits/limits.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { exportRefusal } from "./export-access.ts";

const REFUSAL_STATUS = { invalid: 400, forbidden: 403, "not-found": 404 } as const;

/** Events per page of GET /api/audit: as many unless `limit` asks for fewer, never more */
export const AUDIT_PAGE = { max: 500 };
const DAY_MS = 24 * 60 * 60 * 1000;
const whole = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform(Number);
const PageQuery = z.object({
  /** The first sequence number of the page */
  from: whole.default(0),
  limit: whole.pipe(z.number().min(1)).default(AUDIT_PAGE.max),
});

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
      // One more than the page says whether another page follows
      const events = c.var.scope.auditPage(query.data.from, limit + 1);
      return c.json({
        companyId: c.var.session.companyId,
        events: events.slice(0, limit).map((event) => toWire(event)),
        /** The sequence number the next page starts at, null after the last */
        next: events[limit]?.seq ?? null,
      });
    })
    .post("/audit", async (c) => {
      const parsed = ClientEventRequest.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid" }, 400);
      const { action, subject, signature } = parsed.data;
      // Only owners and admins export, and the subject says what (K-504, P-19)
      const refused =
        action === "export"
          ? exportRefusal(
              db,
              {
                companyId: c.var.session.companyId,
                role: c.var.scope.account(c.var.session.accountId)?.role,
              },
              subject,
            )
          : undefined;
      if (refused) return c.json({ error: refused }, REFUSAL_STATUS[refused]);
      // A signed action happens once; the same subject again would read as a replay (P-20)
      if (c.var.scope.auditHas(action, subject)) return c.json({ error: "duplicate" }, 409);
      const at = now();
      const today = c.var.scope.auditCount(c.var.session.accountId, CLIENT_ACTIONS, at - DAY_MS);
      if (today >= AUDIT_EVENTS_PER_DAY) return c.json({ error: "too-many-requests" }, 429);
      const event = c.var.scope.audit({
        time: at,
        actor: c.var.session.accountId,
        action,
        subject,
        signature,
      });
      return c.json({ seq: event.seq }, 201);
    });
