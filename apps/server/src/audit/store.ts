/**
 * Writes and reads a company's audit chain. Each event is chained to the newest one inside the
 * transaction that stores it, so two events at once cannot share a sequence number.
 */
import { AUDIT_GENESIS, type AuditEvent, type AuditFields, chainAudit } from "@kennwort/core";
import { and, asc, count, desc, eq, gt, gte, inArray, lt } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { auditEvents } from "../db/schema.ts";

type Row = typeof auditEvents.$inferSelect;

const toEvent = (row: Row): AuditEvent => ({
  ...row,
  action: row.action as AuditEvent["action"],
  signature: new Uint8Array(row.signature),
  prevHash: new Uint8Array(row.prevHash),
  hash: new Uint8Array(row.hash),
});

/** Also inside a transaction of the caller's, so an event is stored with what it records or not at all */
export const recordAudit = (
  db: Pick<Db, "transaction">,
  fields: Omit<AuditFields, "seq">,
): AuditEvent =>
  db.transaction((tx) => {
    const last = tx
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.companyId, fields.companyId))
      .orderBy(desc(auditEvents.seq))
      .limit(1)
      .get();
    const event = chainAudit(last ? new Uint8Array(last.hash) : AUDIT_GENESIS, {
      ...fields,
      seq: last ? last.seq + 1 : 0,
    });
    tx.insert(auditEvents)
      .values({
        ...event,
        signature: Buffer.from(event.signature),
        prevHash: Buffer.from(event.prevHash),
        hash: Buffer.from(event.hash),
      })
      .run();
    return event;
  });

/** At most `limit` events from sequence number `from` on, oldest first (#181) */
export const auditPage = (db: Db, companyId: string, from: number, limit: number) =>
  db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.companyId, companyId), gte(auditEvents.seq, from)))
    .orderBy(asc(auditEvents.seq))
    .limit(limit)
    .all()
    .map(toEvent);

/**
 * At most `limit` events right before sequence number `before`, or the newest, oldest first
 * (#184): the primary key read backwards, however long the log is
 */
export const auditPageBefore = (db: Db, companyId: string, before: number | "end", limit: number) =>
  db
    .select()
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.companyId, companyId),
        before === "end" ? undefined : lt(auditEvents.seq, before),
      ),
    )
    .orderBy(desc(auditEvents.seq))
    .limit(limit)
    .all()
    .reverse()
    .map(toEvent);

/** Whether the company's log holds this action on this subject (P-20), by this actor if one is named */
export const auditHas = (
  db: Db,
  companyId: string,
  action: AuditEvent["action"],
  subject: string,
  actor?: string,
) =>
  db
    .select({ seq: auditEvents.seq })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.companyId, companyId),
        eq(auditEvents.action, action),
        eq(auditEvents.subject, subject),
        actor === undefined ? undefined : eq(auditEvents.actor, actor),
      ),
    )
    .limit(1)
    .get() !== undefined;

/** How many of these actions the account put into the company's log after `since` (#181) */
export const auditCount = (
  db: Db,
  companyId: string,
  actor: string,
  actions: readonly AuditEvent["action"][],
  since: number,
) =>
  db
    .select({ n: count() })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.companyId, companyId),
        eq(auditEvents.actor, actor),
        inArray(auditEvents.action, [...actions]),
        gt(auditEvents.time, since),
      ),
    )
    .get()?.n ?? 0;
