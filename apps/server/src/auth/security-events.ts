/**
 * Security events (issue #196; docs/sicherheitsdesign.md, P-02): what the operator and the company
 * need to see of an attack on a sign-in. For the operator one log line per failed sign-in, try on
 * a locked account and reached limit, with the client's address unless turned off
 * (KENNWORT_LOG_ADDRESSES), so fail2ban can ban it (docs/verwaltung.md). For owners and admins one
 * audit event when a series of failures locks an account, at most one per account in the lock's
 * window; the chain cannot be shortened later, so it gets no address.
 *
 * A line carries only what the server chose or checked: a fixed event name, the address from
 * client-address.ts (the connection's, or the one a trusted proxy appended), the ID of an account
 * that exists, a route's path, and an address in its canonical spelling that the account's own key
 * signed. Never what a stranger typed as an account name, and never anything else of a body or header.
 */
import { and, eq, gt } from "drizzle-orm";
import { recordAudit } from "../audit/store.ts";
import type { Db } from "../db/database.ts";
import { accounts, auditEvents } from "../db/schema.ts";
import { type Log, pathForLog } from "../log.ts";
import { LOCKOUT } from "./limits.ts";

export type SecurityEvent =
  | "sign-in-failed"
  | "sign-in-locked"
  | "sign-in-while-locked"
  | "sign-in-other-address"
  | "rate-limited";

type Attempt = { accountId: string; address: string };

export type SecurityEvents = {
  /** A sign-in with a wrong key, after its failure was counted; `way` is how it was tried */
  signInFailed: (attempt: Attempt & { way: string; at: number; locked: boolean }) => void;
  /** A try on an account that is locked */
  signInWhileLocked: (attempt: Attempt) => void;
  /**
   * The account's own key signed for another server's address: KENNWORT_PUBLIC_URL is not the
   * address people open, or a foreign server passed the sign-in on
   */
  signedForOther: (attempt: Attempt & { signedFor: string; expected: string }) => void;
  /** A route answered 429 */
  rateLimited: (path: string, address: string) => void;
};

// client-address.ts gives a canonical address or "unknown"; anything else is not written
const ADDRESS = /^[0-9a-f:.]{2,45}$/i;
// A URL's path arrives percent-encoded; one that is not plain ASCII is not written
const PATH = /^[\x21-\x7e]{1,200}$/;

export const createSecurityEvents = (deps: {
  db: Db;
  log: Log;
  /** Whether the lines carry the client's address */
  logAddresses: boolean;
}): SecurityEvents => {
  const { db, log } = deps;
  // The event and the address come first, in this order: the filter in docs/verwaltung.md
  // anchors on them, before anything a client can influence
  const line = (
    event: SecurityEvent,
    address: string,
    more: { account?: string; path?: string; signedFor?: string; expected?: string },
  ) =>
    log("warn", "security", {
      event,
      address: deps.logAddresses && ADDRESS.test(address) ? address : undefined,
      ...more,
    });
  /** The account as the server knows it; a name nobody has is whatever the client typed */
  const known = (accountId: string) =>
    db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  /**
   * Whether the chain already has a lock of this account in the window. The window of limits.ts
   * slides: with four failures in it, each further one within it locks anew, so "the failure
   * that locks" alone would write an event per try, into a chain nobody can shorten.
   */
  const auditedLately = (account: { id: string; companyId: string }, at: number) =>
    db
      .select({ seq: auditEvents.seq })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.companyId, account.companyId),
          eq(auditEvents.actor, account.id),
          eq(auditEvents.action, "sign-in-locked"),
          gt(auditEvents.time, at - LOCKOUT.windowMs),
        ),
      )
      .limit(1)
      .get() !== undefined;
  return {
    signInFailed: ({ accountId, address, way, at, locked }) => {
      const account = known(accountId);
      const named = account ? { account: account.id } : {};
      line("sign-in-failed", address, named);
      // The failure that locks; while the origin is locked no further one is counted
      if (!locked) return;
      line("sign-in-locked", address, named);
      if (account && !auditedLately(account, at))
        recordAudit(db, {
          companyId: account.companyId,
          time: at,
          actor: account.id,
          action: "sign-in-locked",
          subject: way,
          signature: new Uint8Array(),
        });
    },
    signInWhileLocked: ({ accountId, address }) => {
      const account = known(accountId);
      line("sign-in-while-locked", address, account ? { account: account.id } : {});
    },
    signedForOther: ({ accountId, address, signedFor, expected }) =>
      line("sign-in-other-address", address, { account: accountId, signedFor, expected }),
    rateLimited: (path, address) => {
      const shown = pathForLog(path);
      line("rate-limited", address, PATH.test(shown) ? { path: shown } : {});
    },
  };
};

/** For routes built without a log, such as in tests of other parts */
export const noSecurityEvents: SecurityEvents = {
  signInFailed: () => {},
  signInWhileLocked: () => {},
  signedForOther: () => {},
  rateLimited: () => {},
};
