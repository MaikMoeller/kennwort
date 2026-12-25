/**
 * Writes notifications (K-602, P-24) from events the server handles anyway: one row per
 * recipient, IDs only, then a tickle on the account's live channel and, where the account wants
 * this kind as push, an empty push to its devices. Recipients outside the event's company, who
 * left, or who caused the event themselves get nothing. Each account keeps its newest rows only;
 * notices of a new device within their hold are counted apart (held.ts).
 */
import {
  defaultNotificationPrefs,
  encodeBytes,
  type NotificationKind,
  NotificationPrefs,
  wantsPush,
} from "@kennwort/core";
import { and, desc, eq, gt, inArray, isNull, lt, not, type SQL } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { accounts, notificationPrefs, notifications } from "../db/schema.ts";
import type { createHub } from "../sync/hub.ts";
import { oldestHeld, withinHold } from "./held.ts";

/** Enough for months of a busy team; older ones go when a new one comes */
export const MAX_NOTIFICATIONS = 200;

export type NotifyEvent = {
  companyId: string;
  recipients: readonly string[];
  kind: NotificationKind;
  subject?: string | null;
  actor?: string | null;
  /** When it happened, where the caller wrote the same time elsewhere; the notifier's clock otherwise */
  at?: number;
};
export type Notify = (event: NotifyEvent) => void;
/**
 * What an account's live channel says: something is new among its notifications (null), nothing
 * more; or a vault it is a member of has a new version of an entry (P-21), so its devices pull it.
 * `by` is the session that wrote it, which needs no news of it; it never goes out
 */
export type AccountEvent = null | { vault: string; by?: string | undefined };
export type NotificationHub = ReturnType<typeof createHub<AccountEvent>>;

export const prefsOf = (db: Db, accountId: string): NotificationPrefs => {
  const row = db
    .select()
    .from(notificationPrefs)
    .where(eq(notificationPrefs.accountId, accountId))
    .get();
  const parsed = row ? NotificationPrefs.safeParse(JSON.parse(row.prefs)) : undefined;
  return parsed?.success ? parsed.data : defaultNotificationPrefs();
};

/** The recipients who are current accounts of the company, each once, never the actor */
const currentRecipients = (db: Db, event: NotifyEvent) => {
  const wanted = [...new Set(event.recipients)].filter((id) => id !== event.actor);
  if (wanted.length === 0) return [];
  return db
    .select({ id: accounts.id })
    .from(accounts)
    .where(
      and(
        eq(accounts.companyId, event.companyId),
        inArray(accounts.id, wanted),
        isNull(accounts.leftAt),
      ),
    )
    .all()
    .map((row) => row.id);
};

/**
 * Drops all but the newest MAX_NOTIFICATIONS rows of the account. Notices of a new device within
 * their hold are counted apart, with the same bound: no number of other notices pushes one out
 * (the device it warns of can make those itself, review of #196). Of the held ones the oldest
 * always stays, with the newest up to the bound: who may take a held notice away hangs on the
 * oldest (held.ts), and sign-ins alone must neither drop it nor fill the table.
 */
const prune = (db: Db, accountId: string, at: number) => {
  const held = withinHold(at) as SQL;
  const oldest = oldestHeld(db, accountId, at);
  const groups = [
    { rows: held, keep: MAX_NOTIFICATIONS - 1, after: oldest },
    { rows: not(held), keep: MAX_NOTIFICATIONS, after: undefined },
  ];
  for (const { rows, keep, after } of groups) {
    const inGroup = and(eq(notifications.accountId, accountId), rows);
    const oldestKept = db
      .select({ createdAt: notifications.createdAt })
      .from(notifications)
      .where(inGroup)
      .orderBy(desc(notifications.createdAt))
      .limit(1)
      .offset(keep - 1)
      .get();
    if (oldestKept)
      db.delete(notifications)
        .where(
          and(
            inGroup,
            lt(notifications.createdAt, oldestKept.createdAt),
            after === undefined ? undefined : gt(notifications.createdAt, after),
          ),
        )
        .run();
  }
};

export type NotifierDeps = {
  db: Db;
  now: () => number;
  random?: (length: number) => Uint8Array;
  hub: NotificationHub;
  /** Pushes to the account's devices; absent where push is not set up */
  push?: ((accountId: string) => Promise<void>) | undefined;
};

export const createNotifier = (deps: NotifierDeps): Notify => {
  const random = deps.random ?? ((length) => crypto.getRandomValues(new Uint8Array(length)));
  return (event) => {
    const recipients = currentRecipients(deps.db, event);
    const at = event.at ?? deps.now();
    for (const accountId of recipients) {
      deps.db
        .insert(notifications)
        .values({
          id: encodeBytes(random(16)),
          companyId: event.companyId,
          accountId,
          kind: event.kind,
          subject: event.subject ?? null,
          actor: event.actor ?? null,
          createdAt: at,
        })
        .run();
      prune(deps.db, accountId, at);
      deps.hub.publish(accountId, null);
      if (deps.push && wantsPush(prefsOf(deps.db, accountId), event.kind))
        void deps.push(accountId).catch(() => undefined);
    }
  };
};

/** For routes built without notifications, such as in tests of other parts */
export const noNotify: Notify = () => {};
