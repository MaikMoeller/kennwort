/**
 * Who may sign an export into the audit log (K-504, P-19): owners and admins of the company, for
 * every vault or one vault of the company, as the subject names it. The export itself happens on
 * the device; the client builds the file only once the server took the event, so a member's
 * client gets no export it could hide from the log. A client that skips the server could still
 * decrypt what it can open: that is the limit of any check on the server (P-19, Residual risk).
 */
import { type ClientAction, parseAuditExportSubject, parseExportSubject } from "@kennwort/core";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { vaults } from "../db/schema.ts";

export type ExportRefusal = "invalid" | "forbidden" | "not-found";

type Who = { companyId: string; role: string | undefined };
const manages = (who: Who) => who.role === "owner" || who.role === "admin";

const exportRefusal = (db: Db, who: Who, subject: string): ExportRefusal | undefined => {
  const parsed = parseExportSubject(subject);
  if (!parsed) return "invalid";
  if (!manages(who)) return "forbidden";
  if (parsed.scope.kind === "all") return undefined;
  const vault = db
    .select({ id: vaults.id })
    .from(vaults)
    .where(and(eq(vaults.companyId, who.companyId), eq(vaults.id, parsed.scope.vaultId)))
    .get();
  return vault ? undefined : "not-found";
};

/** The audit log as a file (#184): only for those who may read it, naming format and rows */
const auditExportRefusal = (who: Who, subject: string): ExportRefusal | undefined => {
  if (!parseAuditExportSubject(subject)) return "invalid";
  return manages(who) ? undefined : "forbidden";
};

/** Why the server does not take this action; every other one it takes from any member */
export const refusalOf = (db: Db, who: Who, action: ClientAction, subject: string) => {
  if (action === "export") return exportRefusal(db, who, subject);
  return action === "audit-export" ? auditExportRefusal(who, subject) : undefined;
};
