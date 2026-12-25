/**
 * How the server keeps a vault's log whole (K-305, P-06): it runs the client's own check
 * (verifyLog) over the stored entries and the new one, with the company's root key and the
 * certificates it holds, so it stores nothing an honest client would reject. Whether to trust an
 * entry is still each client's check; this only keeps an honest server consistent.
 */
import {
  bytes,
  type Certificate,
  CertificateWire,
  encodeBytes,
  idKey,
  isLifeAction,
  type LogEntry,
  LogEntryWire,
  type LogError,
  RootChangeWire,
  verifyLog,
} from "@kennwort/core";
import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { supersededOf } from "../account/rekey.ts";
import type { Db } from "../db/database.ts";
import { accountKeys, accounts, companies, rootChanges, vaultLog } from "../db/schema.ts";

type Member = { role: LogEntry["role"]; validUntil: number };

/** What a log entry says about who is in the vault */
type Step = Pick<LogEntry, "action" | "role" | "validUntil"> & { accountId: string };

export const stepOf = (e: LogEntry): Step => ({
  action: e.action,
  role: e.role,
  validUntil: e.validUntil,
  accountId: encodeBytes(e.accountId),
});

/**
 * Who is in the vault by the stored entries, each of which passed verifyLog when it came. A
 * deleted vault has no members: nothing of it is read or written any more (issue #177)
 */
export const membersOf = (steps: readonly Step[]) => {
  const members = new Map<string, Member>();
  for (const e of steps) {
    if (e.action === "delete") return new Map<string, Member>();
    if (e.action === "remove") members.delete(e.accountId);
    // A rotation and a rename name their signer, not a member's access
    else if (e.action !== "rotate" && !isLifeAction(e.action))
      members.set(e.accountId, { role: e.role, validUntil: e.validUntil });
  }
  return members;
};

/** Who was in the vault when a manager deleted it; nobody for a vault that is not deleted */
export const membersAtDeletion = (steps: readonly Step[]) =>
  steps.at(-1)?.action === "delete" ? membersOf(steps.slice(0, -1)) : new Map<string, Member>();

/** A member whose access has not run out, at a time in Unix seconds */
export const isCurrent = (member: Member | undefined, now: number) =>
  member !== undefined && (member.validUntil === 0 || member.validUntil > now);

const certificatesOf = (db: Db, companyId: string) => {
  const rows = db
    .select({ certificate: accountKeys.certificate })
    .from(accountKeys)
    .innerJoin(accounts, eq(accounts.id, accountKeys.accountId))
    .where(eq(accounts.companyId, companyId))
    .all();
  const certificates = new Map<string, Certificate>();
  for (const row of rows) {
    const parsed = row.certificate ? CertificateWire.safeParse(JSON.parse(row.certificate)) : null;
    if (parsed?.success) certificates.set(idKey(parsed.data.accountId), parsed.data);
  }
  return certificates;
};

/** Earlier certificates of the company's accounts that renewed their keys (P-12), by hex ID */
const historyOf = (db: Db, companyId: string) => {
  const ids = db
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.companyId, companyId))
    .all()
    .map((row) => row.id);
  const history = new Map<string, Certificate[]>();
  for (const [id, earlier] of supersededOf(db, ids)) {
    const parsed = earlier.flatMap((c) => {
      const certificate = CertificateWire.safeParse(c);
      return certificate.success ? [certificate.data] : [];
    });
    const account = bytes(16).safeParse(id);
    if (account.success) history.set(idKey(account.data), parsed);
  }
  return history;
};

/**
 * The roots the company replaced, each with the time of its change (K-307 part f, P-07): an account
 * that left before the change keeps the old root's certificate, and the logs it signed or is named
 * in must still take entries, as every client that confirmed the change checks them
 */
const retiredOf = (db: Db, companyId: string) =>
  db
    .select({ change: rootChanges.change })
    .from(rootChanges)
    .where(eq(rootChanges.companyId, companyId))
    .all()
    .flatMap((row) => {
      const change = RootChangeWire.safeParse(JSON.parse(row.change));
      return change.success
        ? [{ publicKey: change.data.oldRootPublicKey, until: change.data.time }]
        : [];
    });

const rootOf = (db: Db, companyId: string) => {
  const company = db.select().from(companies).where(eq(companies.id, companyId)).get();
  const root = bytes(32).safeParse(company?.rootPublicKey ?? "");
  return root.success ? root.data : undefined;
};

export type ChainRefusal = "forbidden" | "invalid";

/** Why the chain would not hold with this entry appended, by the client's own check */
export const chainRefusal = (
  db: Db,
  companyId: string,
  vaultId: Uint8Array,
  entries: LogEntry[],
  now: number,
): ChainRefusal | undefined => {
  const rootPublicKey = rootOf(db, companyId);
  if (!rootPublicKey) return "invalid";
  const trust = {
    rootPublicKey,
    certificates: certificatesOf(db, companyId),
    history: historyOf(db, companyId),
    retired: retiredOf(db, companyId),
    // verifyLog allows the same clock skew (CLOCK_SKEW_SECONDS) as every client
    now,
  };
  const checked = verifyLog(vaultId, entries, trust);
  if (checked.ok) return undefined;
  const forbidden: LogError[] = ["not-manager", "uncertified-signer"];
  return forbidden.includes(checked.error) ? "forbidden" : "invalid";
};

/** The stored log of a vault, entry by entry */
export const storedEntries = (db: Db, vaultId: string) =>
  db
    .select()
    .from(vaultLog)
    .where(eq(vaultLog.vaultId, vaultId))
    .orderBy(asc(vaultLog.seq))
    .all()
    .map((row) => LogEntryWire.parse(JSON.parse(row.entry)));

/**
 * The stored logs of these vaults, only what they say about members, in one query: a request asks
 * who is a member far more often than for the log itself, and parsing every whole entry for it was
 * most of the time a request took (issue #339)
 */
export const storedSteps = (db: Db, vaultIds: readonly string[]) =>
  Map.groupBy(
    db
      .select({
        vaultId: vaultLog.vaultId,
        action: sql<Step["action"]>`${vaultLog.entry} ->> 'action'`,
        role: sql<Step["role"]>`${vaultLog.entry} ->> 'role'`,
        validUntil: sql<number>`${vaultLog.entry} ->> 'validUntil'`,
        accountId: sql<string>`${vaultLog.entry} ->> 'accountId'`,
      })
      .from(vaultLog)
      .where(inArray(vaultLog.vaultId, [...vaultIds]))
      .orderBy(asc(vaultLog.vaultId), asc(vaultLog.seq))
      .all(),
    (step) => step.vaultId,
  );

/** Who is in the vault by its stored log, also those whose access has run out */
export const storedMembers = (db: Db, vaultId: string) =>
  membersOf(storedSteps(db, [vaultId]).get(vaultId) ?? []);

/** The accounts that are current members of a vault by its stored log, at a time in Unix seconds */
export const currentMembers = (db: Db, vaultId: string, now: number) => {
  return new Map([...storedMembers(db, vaultId)].filter(([, member]) => isCurrent(member, now)));
};

/** The epoch of the stored log's newest entry: records are written in it only (P-11) */
export const currentEpoch = (db: Db, vaultId: string) =>
  db
    .select({ epoch: sql<number>`${vaultLog.entry} ->> 'epoch'` })
    .from(vaultLog)
    .where(eq(vaultLog.vaultId, vaultId))
    .orderBy(desc(vaultLog.seq))
    .limit(1)
    .get()?.epoch ?? 0;
