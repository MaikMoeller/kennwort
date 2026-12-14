/**
 * Brakes on guessing (docs/plan.md, Bedrohungsmodell: "Anmeldung durchprobieren"): a rate limit per
 * client address in memory, and a lock after failed sign-ins, kept in the database. The lock counts
 * per account and origin (#180), never per account alone: someone who only knows an account ID
 * uses up their own origin and locks nobody else out (docs/sicherheitsdesign.md, P-02).
 */
import { createHmac } from "node:crypto";
import { and, count, eq, gt, isNull, lte, sql } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { accounts, deviceSessions, loginFailures, notifications } from "../db/schema.ts";
import type { Notify } from "../notifications/notify.ts";
import { addressKey } from "./client-address.ts";
import { deviceOf } from "./devices.ts";

export const LOCKOUT = { failures: 5, windowMs: 15 * 60 * 1000 };
/** The table's cap: a few megabytes; beyond it the oldest rows go, whoever wrote them */
export const MAX_FAILURE_ROWS = 50_000;

/**
 * At most `max` calls per key in `windowMs`; returns whether this call may go on. The keys are kept
 * in the order of their last call, so the idle ones are at the front: every call drops those
 * without a counted call in the window. Its memory is bounded by the keys that called within one
 * window, not by every address ever seen (#181); `size` says how many keys it holds.
 */
export const rateLimiter = (max: number, windowMs: number, now: () => number = Date.now) => {
  const calls = new Map<string, number[]>();
  const allow = (key: string) => {
    const at = now();
    const since = at - windowMs;
    for (const [idle, times] of calls) {
      if ((times.at(-1) ?? Number.NEGATIVE_INFINITY) > since) break;
      calls.delete(idle);
    }
    const recent = (calls.get(key) ?? []).filter((time) => time > since);
    const allowed = recent.length < max;
    // Deleted first, so the key moves to the end of the order
    calls.delete(key);
    calls.set(key, allowed ? [...recent, at] : recent);
    return allowed;
  };
  return Object.assign(allow, { size: () => calls.size });
};

/**
 * The origin of a sign-in from an address no device or session vouches for. The table keeps a
 * keyed hash, not the address: it only has to tell two origins apart, and a stranger's address is
 * nothing the account's data export or a copy of the database should hold.
 */
export const addressOrigin = (secret: string, address: string) =>
  `address:${createHmac("sha256", secret)
    .update(`sign-in-origin:${addressKey(address)}`)
    .digest("base64url")
    .slice(0, 22)}`;
/** The origin of a request that carries a session of the account itself */
export const sessionOrigin = (sessionId: string) => `session:${sessionId}`;

/**
 * The origin of a device the account knows: one that names itself (devices.ts) and signed in to
 * this account before without being signed out since. Its count is its own, so nobody at the same
 * address (NAT, an IPv6 /64, one proxy for all) locks it out. The ID is known to the device, the
 * server and the account's own data export; who else learns it gets one more count, never a way
 * around counting.
 */
export const knownDeviceOrigin = (db: Db, accountId: string, request: Request) => {
  const device = deviceOf(request);
  if (!device) return undefined;
  const known = db
    .select({ id: deviceSessions.sessionId })
    .from(deviceSessions)
    .where(and(eq(deviceSessions.accountId, accountId), eq(deviceSessions.deviceId, device.id)))
    .limit(1)
    .get();
  return known ? `device:${device.id}` : undefined;
};

const from = (accountId: string, origin: string) =>
  and(eq(loginFailures.accountId, accountId), eq(loginFailures.origin, origin));

export const recentFailures = (db: Db, accountId: string, origin: string, now: number) =>
  db
    .select({ n: count() })
    .from(loginFailures)
    .where(and(from(accountId, origin), gt(loginFailures.at, now - LOCKOUT.windowMs)))
    .get()?.n ?? 0;

export const isLocked = (db: Db, accountId: string, origin: string, now: number) =>
  recentFailures(db, accountId, origin, now) >= LOCKOUT.failures;

/**
 * Counts one failure and tells whether the origin reached the limit with it. The table stays
 * bounded: rows past the window go, and beyond `maxRows` the oldest (IDs only grow), so a flood
 * of failures costs the flooder's own oldest counts first and never the disk.
 */
export const recordFailure = (
  db: Db,
  accountId: string,
  origin: string,
  now: number,
  maxRows = MAX_FAILURE_ROWS,
) => {
  db.delete(loginFailures)
    .where(lte(loginFailures.at, now - LOCKOUT.windowMs))
    .run();
  db.insert(loginFailures).values({ accountId, origin, at: now }).run();
  db.delete(loginFailures)
    .where(lte(loginFailures.id, sql`(select max(id) from login_failures) - ${maxRows}`))
    .run();
  return recentFailures(db, accountId, origin, now) === LOCKOUT.failures;
};

export const clearFailures = (db: Db, accountId: string, origin: string) =>
  db.delete(loginFailures).where(from(accountId, origin)).run();

/**
 * A failed sign-in: counted, and once the origin reached the limit the account hears of it
 * (P-24, `sign-in-failed`). At most one unread notice at a time, so failures from many addresses
 * cannot push a person's other notifications out of the list.
 */
export const failedSignIn = (
  { db, notify }: { db: Db; notify: Notify },
  accountId: string,
  origin: string,
  now: number,
) => {
  if (!recordFailure(db, accountId, origin, now)) return false;
  const account = db
    .select({ companyId: accounts.companyId })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .get();
  if (!account) return true;
  const unread = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.accountId, accountId),
        eq(notifications.kind, "sign-in-failed"),
        isNull(notifications.readAt),
      ),
    )
    .limit(1)
    .get();
  if (!unread)
    notify({ companyId: account.companyId, recipients: [accountId], kind: "sign-in-failed" });
  return true;
};
