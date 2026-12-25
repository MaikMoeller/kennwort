/**
 * The only way routes reach company data: a scope bound to the session's company. Every query in it
 * filters by that company, so no route can read another company's rows by forgetting a condition.
 */

import type { AuditEvent, AuditFields } from "@kennwort/core";
import { RootChangeWire } from "@kennwort/core";
import { and, asc, eq } from "drizzle-orm";
import { auditCount, auditHas, auditPage, auditPageBefore, recordAudit } from "../audit/store.ts";
import type { Db } from "../db/database.ts";
import { accounts, companies, rootChanges } from "../db/schema.ts";
import { attachmentScope } from "../sync/attachment-scope.ts";
import { syncScope } from "../sync/scope.ts";
import { shareScope } from "../sync/share-scope.ts";
import { storedJson } from "../web/reply.ts";

export const companyScope = (db: Db, companyId: string) => ({
  ...syncScope(db, companyId),
  ...shareScope(db, companyId),
  ...attachmentScope(db, companyId),
  /** Appends to the company's audit chain (P-20) */
  audit: (fields: Omit<AuditFields, "seq" | "companyId">) =>
    recordAudit(db, { ...fields, companyId }),
  auditPage: (from: number, limit: number) => auditPage(db, companyId, from, limit),
  auditPageBefore: (before: number | "end", limit: number) =>
    auditPageBefore(db, companyId, before, limit),
  auditHas: (action: AuditEvent["action"], subject: string, actor?: string) =>
    auditHas(db, companyId, action, subject, actor),
  auditCount: (actor: string, actions: readonly AuditEvent["action"][], since: number) =>
    auditCount(db, companyId, actor, actions, since),
  company: () => db.select().from(companies).where(eq(companies.id, companyId)).get(),
  /** The changes of the company root, oldest first (K-307 part f, F-14), as stored JSON */
  rootChanges: () =>
    db
      .select()
      .from(rootChanges)
      .where(eq(rootChanges.companyId, companyId))
      .orderBy(asc(rootChanges.id))
      .all()
      .map((row) => storedJson(RootChangeWire, row.change)),
  accounts: () => db.select().from(accounts).where(eq(accounts.companyId, companyId)).all(),
  account: (accountId: string) =>
    db
      .select()
      .from(accounts)
      .where(and(eq(accounts.companyId, companyId), eq(accounts.id, accountId)))
      .get(),
});

export type CompanyScope = ReturnType<typeof companyScope>;
